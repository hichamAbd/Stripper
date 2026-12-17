'use strict';
// Offline nearest-town lookup.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Places = require('../js/places.js');

const fake = {
  countries: { FR: 'France', FJ: 'Fiji', GB: 'United Kingdom' },
  regions: ['FR\tÎle-de-France', 'FJ\tNorthern', 'GB\tEngland'],
  places: [
    'Paris\t488534\t23488\t0\t2139',
    'Montmartre\t488867\t23431\t0\t30',
    'Issy-les-Moulineaux\t488210\t22772\t0\t61',
    'Rambouillet\t486440\t18300\t0\t26',
    'Labasa\t-164167\t1793833\t1\t28',
    'Dateline Village\t-165000\t1799500\t1\t1',
    'London\t515085\t-1257\t2\t8961'
  ].join('\n')
};

test('finds the nearest town and the direction to the photo', () => {
  Places.useData(fake);
  assert.ok(Places.isLoaded());
  const d = Places.describe(48.858092, 2.2945); // Eiffel Tower
  assert.equal(d.near, '4.0 km west of Paris');
  assert.equal(d.where, 'Paris, Île-de-France, France');
  assert.equal(d.place.countryCode, 'FR');
  assert.equal(d.city, undefined, 'the nearest place is already the big city');
});

test('"In X" when the photo is right in town, and the nearest big city within 150 km', () => {
  Places.useData(fake);
  const inTown = Places.describe(48.6441, 1.8302);
  assert.equal(inTown.near, 'In Rambouillet');
  assert.equal(inTown.city, 'Paris, 45 km away');
});

test('no "nearest city" further than 150 km', () => {
  Places.useData(fake);
  const d = Places.describe(-16.4, 179.4);
  assert.match(d.near, /Labasa$/);
  assert.equal(d.city, undefined);
});

test('works across the date line', () => {
  Places.useData(fake);
  const d = Places.describe(-16.5, -179.98); // just east of 180°
  assert.match(d.near, /Dateline Village$/);
  assert.ok(d.place.km > 7 && d.place.km < 8, `${d.place.km} km`);
});

test('distances and compass points', () => {
  const km = Places.distanceKm(48.8534, 2.3488, 51.5085, -0.1257);
  assert.ok(km > 340 && km < 346, `Paris–London ${km}`);
  assert.equal(Places.compass(0), 'north');
  assert.equal(Places.compass(44), 'north-east');
  assert.equal(Places.compass(-90), 'west');
  assert.equal(Places.compass(359), 'north');
});

test('data/places.js is well formed and attributed', () => {
  const file = path.join(__dirname, '..', 'data', 'places.js');
  const src = fs.readFileSync(file, 'utf8');
  assert.match(src, /GeoNames/);
  assert.match(src, /CC BY 4\.0/);
  const data = require(file);
  const lines = data.places.split('\n');
  assert.ok(lines.length >= 3);
  for (const line of lines.slice(0, 2000)) {
    const f = line.split('\t');
    assert.equal(f.length, 5, line);
    assert.ok(Math.abs(+f[1]) <= 900000 && Math.abs(+f[2]) <= 1800000, line);
    assert.ok(data.regions[+f[3]] != null, line);
  }
  for (const r of data.regions) assert.ok(data.countries[r.split('\t')[0]], r);
  Places.useData(data);
  assert.equal(Places.describe(48.858092, 2.2945).place.country, 'France');
});

test('a city district still names the city it belongs to', () => {
  Places.useData({
    countries: { FR: 'France' },
    regions: ['FR\tÎle-de-France'],
    places: ['Paris\t488534\t23488\t0\t2139', 'Paris 16 Passy\t488603\t22700\t0\t159', 'Paris 15 Vaugirard\t488412\t22999\t0\t236'].join('\n')
  });
  const d = Places.describe(48.858092, 2.2945);
  assert.match(d.near, /of Paris 16 Passy$/);
  assert.equal(d.city, 'Paris, 4.0 km away');
});
