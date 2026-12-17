/*!
 * Stripper — places.js
 *
 * Offline "where is this?" lookup: finds the nearest town to a GPS position
 * in a list of ~150,000 places stored in data/places.js (from GeoNames,
 * CC BY 4.0). Nothing is sent anywhere. The list is only loaded the first
 * time a photo with GPS shows up.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StripperPlaces = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  var index = null;       // parsed data
  var loading = null;     // Promise while data/places.js loads

  var COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

  function compass(deg) {
    return COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
  }

  /** data = { countries: {CC: name}, regions: ["CC\tName", …], places: "name\tlat*1e4\tlon*1e4\tregion\tpop/1000\n…" } */
  function useData(data) {
    var lines = data.places.split('\n');
    var n = lines.length;
    var lat = new Float64Array(n), lon = new Float64Array(n), region = new Int32Array(n), pop = new Int32Array(n);
    var names = new Array(n), count = 0;
    for (var i = 0; i < n; i++) {
      var f = lines[i].split('\t');
      if (f.length < 5) continue;
      names[count] = f[0];
      lat[count] = +f[1] / 1e4;
      lon[count] = +f[2] / 1e4;
      region[count] = +f[3];
      pop[count] = +f[4];
      count++;
    }
    var regions = data.regions.map(function (r) {
      var t = r.split('\t');
      return { cc: t[0], name: t[1] || '', country: data.countries[t[0]] || t[0] };
    });
    index = { count: count, names: names, lat: lat, lon: lon, region: region, pop: pop, regions: regions };
    return api;
  }

  /** Load data/places.js with a <script> tag (works offline and from file://). */
  function load(src) {
    if (index) return Promise.resolve(api);
    if (loading) return loading;
    if (root.StripperPlacesData) return Promise.resolve(useData(root.StripperPlacesData));
    loading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src || 'data/places.js';
      s.async = true;
      s.onload = function () {
        if (root.StripperPlacesData) resolve(useData(root.StripperPlacesData));
        else reject(new Error('places data missing'));
        root.StripperPlacesData = null; // parsed copy is kept; free the raw string
      };
      s.onerror = function () { loading = null; reject(new Error('places data failed to load')); };
      document.head.appendChild(s);
    });
    return loading;
  }

  var R = 6371.0088; // mean Earth radius, km
  var RAD = Math.PI / 180;

  function distanceKm(lat1, lon1, lat2, lon2) {
    var dLat = (lat2 - lat1) * RAD, dLon = (lon2 - lon1) * RAD;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  function bearing(lat1, lon1, lat2, lon2) {
    var y = Math.sin((lon2 - lon1) * RAD) * Math.cos(lat2 * RAD);
    var x = Math.cos(lat1 * RAD) * Math.sin(lat2 * RAD) -
      Math.sin(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.cos((lon2 - lon1) * RAD);
    return (Math.atan2(y, x) / RAD + 360) % 360;
  }

  function place(i, lat, lon) {
    var reg = index.regions[index.region[i]] || { cc: '', name: '', country: '' };
    return {
      name: index.names[i],
      region: reg.name,
      country: reg.country,
      countryCode: reg.cc,
      population: index.pop[i] * 1000,
      km: distanceKm(index.lat[i], index.lon[i], lat, lon),
      // direction from the place to the photo: "1.2 km north-east of X"
      direction: compass(bearing(index.lat[i], index.lon[i], lat, lon))
    };
  }

  var METRO = Math.pow(30 / 111.2, 2); // 30 km, in squared degrees

  /**
   * Nearest place, plus the city it belongs to: the biggest city of 100,000+
   * people within 30 km (so a district like "Paris 16 Passy" still says
   * Paris), or else the nearest one within 150 km.
   */
  function nearest(lat, lon) {
    if (!index || !index.count) return null;
    var cosLat = Math.cos(lat * RAD);
    var best = -1, bestD = Infinity, city = -1, cityD = Infinity, metro = -1, metroPop = 0;
    for (var i = 0; i < index.count; i++) {
      var dLon = index.lon[i] - lon;
      if (dLon > 180) dLon -= 360; else if (dLon < -180) dLon += 360;
      var dx = dLon * cosLat, dy = index.lat[i] - lat;
      var d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
      if (index.pop[i] >= 100) {
        if (d < cityD) { cityD = d; city = i; }
        if (d < METRO && index.pop[i] > metroPop) { metroPop = index.pop[i]; metro = i; }
      }
    }
    if (metro >= 0) city = metro;
    var near = place(best, lat, lon);
    var big = city >= 0 && city !== best ? place(city, lat, lon) : null;
    if (big && big.km > 150) big = null;
    return { place: near, city: big };
  }

  function formatKm(km) {
    if (km < 1) return Math.max(10, Math.round(km * 1000 / 10) * 10) + ' m';
    return (km < 10 ? km.toFixed(1) : Math.round(km)) + ' km';
  }

  /** Plain-language description, e.g. near: "1.2 km north-east of Montmartre". */
  function describe(lat, lon) {
    var r = nearest(lat, lon);
    if (!r) return null;
    var p = r.place;
    var where = [p.name, p.region !== p.name ? p.region : '', p.country].filter(Boolean).join(', ');
    var near = p.km < 0.5 ? 'In ' + p.name : formatKm(p.km) + ' ' + p.direction + ' of ' + p.name;
    var out = { near: near, where: where, countryName: p.country, place: p };
    if (r.city) out.city = r.city.name + ', ' + formatKm(r.city.km) + ' away';
    return out;
  }

  var api = {
    load: load,
    useData: useData,
    nearest: nearest,
    describe: describe,
    isLoaded: function () { return !!index; },
    distanceKm: distanceKm,
    compass: compass
  };
  return api;
});
