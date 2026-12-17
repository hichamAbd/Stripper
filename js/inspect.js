/*!
 * Stripper — inspect.js
 *
 * Turns the raw metadata found by metadata.js into plain-language findings:
 * where, when, which device, how it was shot, and what happened to the photo
 * since. Plus a full list of every raw tag. Pure functions, no network.
 */
(function (root, factory) {
  'use strict';
  var meta = typeof module === 'object' && module.exports ? require('./metadata.js') : root.StripperMeta;
  var api = factory(meta);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StripperInspect = api;
})(typeof self !== 'undefined' ? self : this, function (Meta) {
  'use strict';

  var tidy = Meta.tidy;
  var EMPTY = new Map();

  // ---------------------------------------------------------------------------
  // Tag names (readable) for the "All details" list
  // ---------------------------------------------------------------------------

  var IFD0_NAMES = {
    0x0100: 'Image width', 0x0101: 'Image height', 0x0102: 'Bits per sample', 0x0103: 'Compression',
    0x0106: 'Photometric interpretation', 0x010E: 'Description', 0x010F: 'Make', 0x0110: 'Model',
    0x0111: 'Strip offsets', 0x0112: 'Orientation', 0x0115: 'Samples per pixel', 0x0116: 'Rows per strip',
    0x0117: 'Strip byte counts', 0x011A: 'X resolution', 0x011B: 'Y resolution', 0x011C: 'Planar configuration',
    0x0128: 'Resolution unit', 0x0131: 'Software', 0x0132: 'Date modified', 0x013B: 'Artist',
    0x013C: 'Host computer', 0x013E: 'White point', 0x013F: 'Primary chromaticities',
    0x0201: 'Thumbnail offset', 0x0202: 'Thumbnail length', 0x0211: 'YCbCr coefficients',
    0x0213: 'YCbCr positioning', 0x0214: 'Reference black/white', 0x4746: 'Rating', 0x4749: 'Rating percent',
    0x8298: 'Copyright', 0x8769: 'EXIF block offset', 0x8825: 'GPS block offset', 0x9C9B: 'Windows title',
    0x9C9C: 'Windows comment', 0x9C9D: 'Windows author', 0x9C9E: 'Windows keywords', 0x9C9F: 'Windows subject',
    0xC62F: 'Camera serial number', 0xA005: 'Interoperability offset'
  };

  var EXIF_NAMES = {
    0x829A: 'Exposure time', 0x829D: 'F-number', 0x8822: 'Exposure program', 0x8827: 'ISO',
    0x8830: 'Sensitivity type', 0x8831: 'Standard output sensitivity', 0x8832: 'Recommended exposure index',
    0x9000: 'EXIF version', 0x9003: 'Date taken', 0x9004: 'Date digitised', 0x9010: 'Time zone (modified)',
    0x9011: 'Time zone (taken)', 0x9012: 'Time zone (digitised)', 0x9101: 'Components configuration',
    0x9102: 'Compressed bits per pixel', 0x9201: 'Shutter speed value', 0x9202: 'Aperture value',
    0x9203: 'Brightness value', 0x9204: 'Exposure compensation', 0x9205: 'Max aperture',
    0x9206: 'Subject distance', 0x9207: 'Metering mode', 0x9208: 'Light source', 0x9209: 'Flash',
    0x920A: 'Focal length', 0x9214: 'Subject area', 0x927C: 'Maker note', 0x9286: 'User comment',
    0x9290: 'Sub-second (modified)', 0x9291: 'Sub-second (taken)', 0x9292: 'Sub-second (digitised)',
    0xA000: 'FlashPix version', 0xA001: 'Colour space', 0xA002: 'Original width', 0xA003: 'Original height',
    0xA005: 'Interoperability offset', 0xA20E: 'Focal plane X resolution', 0xA20F: 'Focal plane Y resolution',
    0xA210: 'Focal plane resolution unit', 0xA217: 'Sensing method', 0xA300: 'File source',
    0xA301: 'Scene type', 0xA401: 'Custom rendered', 0xA402: 'Exposure mode', 0xA403: 'White balance',
    0xA404: 'Digital zoom ratio', 0xA405: 'Focal length (35 mm equivalent)', 0xA406: 'Scene capture type',
    0xA407: 'Gain control', 0xA408: 'Contrast', 0xA409: 'Saturation', 0xA40A: 'Sharpness',
    0xA40C: 'Subject distance range', 0xA420: 'Unique image ID', 0xA430: 'Owner name',
    0xA431: 'Camera serial number', 0xA432: 'Lens specification', 0xA433: 'Lens make', 0xA434: 'Lens model',
    0xA435: 'Lens serial number', 0xA460: 'Composite image'
  };

  var GPS_NAMES = {
    0x00: 'GPS version', 0x01: 'Latitude reference', 0x02: 'Latitude', 0x03: 'Longitude reference',
    0x04: 'Longitude', 0x05: 'Altitude reference', 0x06: 'Altitude', 0x07: 'GPS time (UTC)',
    0x08: 'Satellites', 0x09: 'Receiver status', 0x0A: 'Measure mode', 0x0B: 'Precision (DOP)',
    0x0C: 'Speed unit', 0x0D: 'Speed', 0x0E: 'Direction of movement reference', 0x0F: 'Direction of movement',
    0x10: 'Camera direction reference', 0x11: 'Camera direction', 0x12: 'Map datum',
    0x17: 'Destination bearing reference', 0x18: 'Destination bearing', 0x1B: 'Processing method',
    0x1C: 'Area information', 0x1D: 'GPS date', 0x1E: 'Differential correction', 0x1F: 'Horizontal accuracy (m)'
  };

  var IPTC_NAMES = {
    5: 'Object name', 7: 'Edit status', 10: 'Urgency', 15: 'Category', 20: 'Supplemental category',
    25: 'Keywords', 40: 'Special instructions', 55: 'Date created', 60: 'Time created',
    62: 'Digital creation date', 63: 'Digital creation time', 65: 'Originating program', 70: 'Program version',
    80: 'By-line (author)', 85: 'By-line title', 90: 'City', 92: 'Sub-location', 95: 'Province / state',
    100: 'Country code', 101: 'Country', 103: 'Transmission reference', 105: 'Headline', 110: 'Credit',
    115: 'Source', 116: 'Copyright notice', 118: 'Contact', 120: 'Caption', 122: 'Caption writer'
  };

  var ENUMS = {
    0x0112: { 1: 'normal', 2: 'mirrored', 3: 'upside down', 4: 'mirrored vertically', 5: 'mirrored, rotated 90° left',
      6: 'rotated 90° right', 7: 'mirrored, rotated 90° right', 8: 'rotated 90° left' },
    0x0128: { 1: 'none', 2: 'inches', 3: 'centimetres' },
    0x8822: { 0: 'not defined', 1: 'manual', 2: 'automatic', 3: 'aperture priority', 4: 'shutter priority',
      5: 'creative', 6: 'action', 7: 'portrait', 8: 'landscape' },
    0x9207: { 0: 'unknown', 1: 'average', 2: 'centre-weighted', 3: 'spot', 4: 'multi-spot', 5: 'pattern', 6: 'partial' },
    0xA001: { 1: 'sRGB', 65535: 'uncalibrated' },
    0xA402: { 0: 'auto', 1: 'manual', 2: 'auto bracket' },
    0xA403: { 0: 'auto', 1: 'manual' },
    0xA406: { 0: 'standard', 1: 'landscape', 2: 'portrait', 3: 'night' },
    0xA217: { 1: 'not defined', 2: 'one-chip colour sensor', 3: 'two-chip', 4: 'three-chip', 5: 'colour sequential',
      7: 'trilinear', 8: 'colour sequential linear' }
  };

  // ---------------------------------------------------------------------------
  // Value helpers
  // ---------------------------------------------------------------------------

  function tiffOf(report) {
    var t = report.raw && report.raw.tiff[0];
    return t || { ifd0: EMPTY, exif: EMPTY, gps: EMPTY, ifd1: EMPTY };
  }

  function str(tags, tag) {
    var v = tags.get(tag);
    return v && typeof v.value === 'string' ? tidy(v.value) : '';
  }

  function num(tags, tag, i) {
    var v = tags.get(tag);
    if (!v) return null;
    if (Array.isArray(v.value)) return v.value.length > (i || 0) ? v.value[i || 0] : null;
    if (v.value && v.value.bytes) return v.value.bytes.length > (i || 0) ? v.value.bytes[i || 0] : null;
    return null;
  }

  function round(n, digits) {
    var p = Math.pow(10, digits || 0);
    return Math.round(n * p) / p;
  }

  function itemValue(report, label) {
    for (var i = 0; i < report.items.length; i++) if (report.items[i].label === label) return report.items[i].value;
    return '';
  }

  function xmpAll(report, name) {
    var xmp = (report.raw && report.raw.xmp) || [];
    for (var i = 0; i < xmp.length; i++) {
      var v = Meta.xmpValue(xmp[i], name);
      if (v) return v;
    }
    return '';
  }

  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  var COMPASS = ['North', 'North-east', 'East', 'South-east', 'South', 'South-west', 'West', 'North-west'];
  function compass(deg) { return COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]; }

  // ---------------------------------------------------------------------------
  // Dates
  // ---------------------------------------------------------------------------

  /** Parse "2026:11:07 18:30:12" or "2026-11-07T18:30:12+01:00" into local parts. */
  function parseDate(s) {
    var m = /^(\d{4})[:\-](\d{2})[:\-](\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?(?:\.\d+)?\s*(Z|[+\-]\d{2}:?\d{2})?/.exec(s || '');
    if (!m || +m[1] < 1900 || +m[2] < 1 || +m[2] > 12 || +m[3] < 1) return null;
    return {
      y: +m[1], mo: +m[2], d: +m[3], h: m[4] != null ? +m[4] : null, mi: m[5] != null ? +m[5] : 0, s: m[6] ? +m[6] : 0,
      offset: m[7] ? parseOffset(m[7]) : null
    };
  }

  /** "+01:00" → 60 (minutes) */
  function parseOffset(s) {
    if (!s) return null;
    if (s === 'Z') return 0;
    var m = /^([+\-])(\d{2}):?(\d{2})$/.exec(s.trim());
    if (!m) return null;
    return (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]);
  }

  function formatOffset(min) {
    var sign = min < 0 ? '−' : '+', a = Math.abs(min);
    return 'UTC' + sign + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0');
  }

  var DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
    'October', 'November', 'December'];

  function localMs(p) { return Date.UTC(p.y, p.mo - 1, p.d, p.h || 0, p.mi || 0, p.s || 0); }

  function formatLocal(p) {
    var wd = new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay();
    var s = DAY[wd] + ' ' + p.d + ' ' + MONTH[p.mo - 1] + ' ' + p.y;
    if (p.h != null) s += ' at ' + String(p.h).padStart(2, '0') + ':' + String(p.mi).padStart(2, '0');
    return s;
  }

  function partOfDay(h) {
    if (h == null) return '';
    if (h < 5) return 'night';
    if (h < 12) return 'morning';
    if (h < 17) return 'afternoon';
    if (h < 21) return 'evening';
    return 'night';
  }

  function ago(ms) {
    var s = ms / 1000;
    if (s < -3600) return 'in the future: the camera’s clock was probably wrong';
    if (s < 3600) return 'less than an hour ago';
    var h = s / 3600;
    if (h < 48) return plural(Math.round(h), 'hour') + ' ago';
    var d = h / 24;
    if (d < 60) return plural(Math.round(d), 'day') + ' ago';
    var mo = d / 30.44;
    if (mo < 24) return plural(Math.round(mo), 'month') + ' ago';
    return plural(Math.floor(d / 365.25), 'year') + ' ago';
  }

  function durationBetween(ms) {
    var min = Math.round(ms / 60000);
    if (min < 60) return plural(min, 'minute');
    var h = Math.round(min / 60);
    if (h < 48) return plural(h, 'hour');
    var d = Math.round(h / 24);
    if (d < 60) return plural(d, 'day');
    var mo = Math.round(d / 30.44);
    if (mo < 24) return plural(mo, 'month');
    return plural(Math.round(d / 365.25), 'year');
  }

  // Well-known places per UTC offset (minutes). "(summer)" = daylight saving time.
  var ZONES = {
    '-600': 'Hawaii', '-540': 'Alaska', '-480': 'Los Angeles or Vancouver', '-420': 'Denver, Phoenix, or Los Angeles in summer',
    '-360': 'Chicago, Mexico City, or Denver in summer', '-300': 'New York, Toronto, Bogotá or Lima, or Chicago in summer',
    '-240': 'New York in summer, Santiago, Caracas or the Caribbean', '-180': 'São Paulo, Buenos Aires or Montevideo',
    '0': 'London, Dublin, Lisbon, Dakar or Accra', '60': 'Paris, Berlin, Madrid, Rome, Lagos or Casablanca, or London in summer',
    '120': 'Athens, Helsinki, Cairo or Johannesburg, or Paris and Berlin in summer',
    '180': 'Moscow, Istanbul, Riyadh or Nairobi, or Athens in summer', '210': 'Tehran', '240': 'Dubai, Baku or Mauritius',
    '270': 'Kabul', '300': 'Karachi, Tashkent or the Maldives', '330': 'India or Sri Lanka', '345': 'Nepal',
    '360': 'Dhaka or Almaty', '390': 'Myanmar', '420': 'Bangkok, Jakarta or Ho Chi Minh City',
    '480': 'Beijing, Singapore, Hong Kong, Manila or Perth', '540': 'Tokyo or Seoul', '570': 'Adelaide or Darwin',
    '600': 'Sydney, Melbourne or Brisbane', '660': 'Sydney or Melbourne in summer', '720': 'Auckland or Fiji',
    '780': 'Auckland in summer or Tonga'
  };

  // ---------------------------------------------------------------------------
  // Sun position (NOAA-style approximation, accurate to well under a degree)
  // ---------------------------------------------------------------------------

  function sunElevation(ms, lat, lon) {
    var rad = Math.PI / 180;
    var d = ms / 86400000 + 2440587.5 - 2451545.0;
    var g = (357.529 + 0.98560028 * d) * rad;
    var q = 280.459 + 0.98564736 * d;
    var L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad;
    var e = (23.439 - 0.00000036 * d) * rad;
    var ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / rad;
    var dec = Math.asin(Math.sin(e) * Math.sin(L));
    var gmst = (18.697374558 + 24.06570982441908 * d) % 24;
    var ha = ((gmst * 15 + lon - ra) % 360) * rad;
    var el = Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha));
    return el / rad;
  }

  function daylight(el) {
    var deg = Math.abs(Math.round(el)) + '°';
    if (el > 10) return { value: 'Daylight', note: 'the sun was ' + deg + ' above the horizon' };
    if (el > 0) return { value: 'Low sun, around sunrise or sunset', note: 'the sun was ' + deg + ' above the horizon' };
    if (el > -6) return { value: 'Twilight, just before sunrise or after sunset', note: 'the sun was ' + deg + ' below the horizon' };
    return { value: 'Dark: it was night', note: 'the sun was ' + deg + ' below the horizon' };
  }

  // ---------------------------------------------------------------------------
  // Devices
  // ---------------------------------------------------------------------------

  var SAMSUNG = {
    'SM-G991': 'S21', 'SM-G996': 'S21+', 'SM-G998': 'S21 Ultra', 'SM-G990': 'S21 FE',
    'SM-S901': 'S22', 'SM-S906': 'S22+', 'SM-S908': 'S22 Ultra',
    'SM-S911': 'S23', 'SM-S916': 'S23+', 'SM-S918': 'S23 Ultra', 'SM-S711': 'S23 FE',
    'SM-S921': 'S24', 'SM-S926': 'S24+', 'SM-S928': 'S24 Ultra', 'SM-S721': 'S24 FE',
    'SM-S931': 'S25', 'SM-S936': 'S25+', 'SM-S938': 'S25 Ultra',
    'SM-F936': 'Z Fold4', 'SM-F946': 'Z Fold5', 'SM-F956': 'Z Fold6',
    'SM-F721': 'Z Flip4', 'SM-F731': 'Z Flip5', 'SM-F741': 'Z Flip6',
    'SM-A536': 'A53', 'SM-A546': 'A54', 'SM-A556': 'A55', 'SM-A346': 'A34', 'SM-A356': 'A35',
    'SM-A146': 'A14', 'SM-A155': 'A15', 'SM-A256': 'A25'
  };

  var PHONE_MAKERS = /^(apple|samsung|google|xiaomi|redmi|poco|huawei|honor|oneplus|oppo|vivo|realme|motorola|nokia|hmd|nothing|fairphone|asus|zte|tecno|infinix)/i;

  function cleanMake(make) {
    var m = (make || '').replace(/\b(corporation|corp\.?|imaging|co\.,? ?ltd\.?|inc\.?|company)\b/gi, '').replace(/\s+/g, ' ').trim();
    if (m && (m === m.toUpperCase() || m === m.toLowerCase()) && m.length > 3) {
      m = m.toLowerCase().replace(/\b\w/g, function (c) { return c.toUpperCase(); });
    }
    return m;
  }

  function deviceInfo(make, model) {
    if (!make && !model) return null;
    var isPhone = PHONE_MAKERS.test(make || '') || /iphone|ipad|pixel|galaxy|^sm-|xperia/i.test(model || '');
    var kind = /ipad|tab/i.test(model || '') ? 'Tablet' : isPhone ? 'Phone' : 'Camera';
    var name, note = '';
    if (/^SM-/i.test(model || '')) {
      var key = model.slice(0, 7).toUpperCase();
      name = SAMSUNG[key] ? 'Samsung Galaxy ' + SAMSUNG[key] : 'Samsung Galaxy';
      note = 'model code ' + model;
    } else {
      var mk = cleanMake(make);
      name = model && mk && model.toLowerCase().indexOf(mk.toLowerCase()) === 0 ? model : [mk, model].filter(Boolean).join(' ');
    }
    return { kind: kind, name: name, note: note, isPhone: isPhone };
  }

  function lensInfo(lensModel, f35, isPhone) {
    var lm = (lensModel || '').toLowerCase();
    if (/front|selfie|truedepth/.test(lm)) return 'Front camera: a selfie';
    if (!f35) return /back|rear/.test(lm) ? 'Back camera' : '';
    if (isPhone) {
      if (f35 < 20) return 'Ultra-wide camera (0.5×)';
      var zoom = f35 / 26;
      if (zoom < 1.4) return 'Main camera (1×)';
      return 'Zoom: about ' + (zoom < 2.5 ? round(zoom, 1) : Math.round(zoom)) + '×';
    }
    if (f35 < 24) return 'Wide-angle lens (' + f35 + ' mm)';
    if (f35 > 70) return 'Telephoto lens (' + f35 + ' mm)';
    return 'Standard lens (' + f35 + ' mm)';
  }

  function softwareName(make, model, sw) {
    if (/apple/i.test(make || '') && /^\d+(\.\d+)*$/.test(sw || '')) return (/ipad/i.test(model || '') ? 'iPadOS ' : 'iOS ') + sw;
    return sw;
  }

  var EDITORS = /photoshop|lightroom|gimp|snapseed|pixelmator|affinity|picsart|canva|facetune|vsco|capture one|darktable|luminar|paint\.net|meitu|airbrush|lensa|remini|photoroom|polarr|fotor|befunky|photopea|krita|acdsee|picasa|instagram|snapchat|photoscape|picmonkey|pixlr|inshot|lightx/i;

  // ---------------------------------------------------------------------------
  // JPEG quality (from the size of its quantisation tables)
  // ---------------------------------------------------------------------------

  var STD_LUMA = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56,
    14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92,
    49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];

  function scaledSum(q) {
    var scale = q < 50 ? 5000 / q : 200 - 2 * q, sum = 0;
    for (var i = 0; i < 64; i++) sum += Math.min(255, Math.max(1, Math.floor((STD_LUMA[i] * scale + 50) / 100)));
    return sum;
  }

  function jpegQuality(quant) {
    if (!quant || quant[0] == null) return null;
    var best = 0, bestDiff = Infinity;
    for (var q = 1; q <= 100; q++) {
      var diff = Math.abs(scaledSum(q) - quant[0]);
      if (diff < bestDiff) { bestDiff = diff; best = q; }
    }
    return best;
  }

  // ---------------------------------------------------------------------------
  // AI / provenance signals
  // ---------------------------------------------------------------------------

  var AI_NAMES = [
    ['OpenAI', /openai|dall[\s\-·.]?e|chatgpt|gpt-4o|\bsora\b/i], ['Adobe Firefly', /firefly/i], ['Midjourney', /midjourney/i],
    ['Google AI', /gemini|imagen|google ai|nano banana/i], ['Microsoft', /microsoft designer|bing image creator|copilot/i],
    ['Meta AI', /meta ai|imagine with meta/i], ['Stable Diffusion', /stable[ _]?diffusion|stability\.ai|sdxl/i],
    ['Flux', /\bflux(\.1)?\b|black ?forest/i], ['Ideogram', /ideogram/i], ['Leonardo AI', /leonardo\.ai/i]
  ];

  var SOURCE_TYPES = {
    trainedAlgorithmicMedia: { value: 'Labelled as made with AI', tone: 'warn' },
    compositeWithTrainedAlgorithmicMedia: { value: 'Labelled as edited with AI', tone: 'warn' },
    algorithmicMedia: { value: 'Labelled as computer-generated', tone: 'warn' },
    compositeSynthetic: { value: 'Labelled as a composite with generated parts', tone: 'warn' },
    screenCapture: { value: 'Labelled as a screenshot' },
    digitalCapture: { value: 'Labelled as taken with a camera' },
    computationalCapture: { value: 'Labelled as taken with a camera (with processing)' },
    negativeFilm: { value: 'Labelled as scanned from film' },
    positiveFilm: { value: 'Labelled as scanned from film' },
    print: { value: 'Labelled as scanned from a print' },
    digitalArt: { value: 'Labelled as digital art' },
    composite: { value: 'Labelled as a composite of several images' }
  };

  var AI_TEXT_KEYS = /^(parameters|prompt|workflow|dream|sd-metadata|invokeai_metadata|negative_prompt)$/i;

  // ---------------------------------------------------------------------------
  // Findings
  // ---------------------------------------------------------------------------

  function F(label, value, extra) {
    var f = { label: label, value: String(value) };
    if (extra) for (var k in extra) if (extra[k] != null && extra[k] !== '') f[k] = extra[k];
    return f;
  }

  var FORMAT_NAMES = { jpeg: 'JPEG', png: 'PNG', webp: 'WebP', heic: 'HEIC', avif: 'AVIF', gif: 'GIF', tiff: 'TIFF', unknown: 'Unknown' };

  /**
   * @param report  result of StripperMeta.scan()
   * @param ctx     { fileName, fileSize, decoded: {width, height}, now: Date|ms, places: StripperPlaces|null }
   */
  function analyze(report, ctx) {
    ctx = ctx || {};
    var now = ctx.now != null ? +ctx.now : Date.now();
    var t = tiffOf(report);
    var ifd0 = t.ifd0, exif = t.exif, gps = t.gps, ifd1 = t.ifd1;
    var raw = report.raw || { xmp: [], iptc: [], text: [], structure: [] };

    var where = [], when = [], device = [], shot = [], history = [], people = [], file = [];

    // ---------- Device (needed early for lens and software) ----------
    var make = str(ifd0, 0x010F), model = str(ifd0, 0x0110) || xmpAll(report, 'tiff:Model');
    if (!make) make = xmpAll(report, 'tiff:Make');
    var dev = deviceInfo(make, model);
    if (dev) device.push(F(dev.kind, dev.name, { note: dev.note, tone: 'warn' }));
    var f35 = num(exif, 0xA405);
    var lensModel = str(exif, 0xA434);
    var lens = lensInfo(lensModel, f35, dev && dev.isPhone);
    if (lens) device.push(F('Lens', lens, { note: lensModel, tone: /selfie/.test(lens) ? 'warn' : null }));
    else if (lensModel) device.push(F('Lens', lensModel));
    var sw = str(ifd0, 0x0131);
    var swName = softwareName(make, model, sw);
    if (swName && !EDITORS.test(swName)) device.push(F('Software', swName));
    ['Device name', 'Camera serial number', 'Lens serial number', 'Owner name', 'Unique photo ID'].forEach(function (label) {
      var v = itemValue(report, label);
      if (v) device.push(F(label, v, { tone: 'warn', note: label === 'Unique photo ID' ? 'can link copies of the same photo together' : null }));
    });

    // ---------- Where ----------
    var g = report.gps;
    if (g) {
      var placeDesc = ctx.places && ctx.places.isLoaded && ctx.places.isLoaded() ? ctx.places.describe(g.lat, g.lon) : null;
      if (placeDesc) {
        where.push(F('Near', placeDesc.near, { note: placeDesc.where, tone: 'danger' }));
        if (placeDesc.city) where.push(F('Close to', placeDesc.city));
      } else if (ctx.placesPending) {
        where.push(F('Near', 'Looking up the nearest town…', { pending: true }));
      }
      var coords = round(g.lat, 5).toFixed(5) + ', ' + round(g.lon, 5).toFixed(5);
      where.push(F('Coordinates', Meta.formatCoords({ lat: g.lat, lon: g.lon, alt: null }),
        { copy: coords, tone: placeDesc ? null : 'danger', action: { type: 'maps', lat: g.lat, lon: g.lon } }));
      if (g.alt != null) where.push(F('Altitude', Math.round(g.alt) + ' m above sea level'));
    }
    var dir = num(gps, 0x11);
    if (dir != null && isFinite(dir)) {
      where.push(F('Camera facing', compass(dir) + ' (' + Math.round(dir) + '°)',
        { note: str(gps, 0x10) === 'M' ? 'magnetic compass' : 'compass direction of the lens' }));
    }
    var acc = num(gps, 0x1F);
    if (acc != null && isFinite(acc) && acc > 0) where.push(F('GPS accuracy', 'within ' + Math.max(1, Math.round(acc)) + ' m'));
    var speed = num(gps, 0x0D);
    if (speed != null && isFinite(speed) && speed > 0.5) {
      var unit = str(gps, 0x0C) || 'K';
      var kmh = unit === 'M' ? speed * 1.609344 : unit === 'N' ? speed * 1.852 : speed;
      where.push(F('Moving', Math.round(kmh) + ' km/h', {
        note: kmh > 25 ? 'probably in a car, bus or train' : kmh > 8 ? 'cycling or running pace' : 'walking pace'
      }));
    }
    ['Location', 'Sub-location', 'City', 'State / region', 'Country'].forEach(function (label) {
      var v = itemValue(report, label);
      if (v) where.push(F(label, v, { tone: 'danger', note: 'written into the photo by an app' }));
    });

    // ---------- When ----------
    var takenRaw = str(exif, 0x9003) || str(exif, 0x9004) || xmpAll(report, 'exif:DateTimeOriginal') ||
      xmpAll(report, 'photoshop:DateCreated') || xmpAll(report, 'xmp:CreateDate') || str(ifd0, 0x0132);
    var taken = parseDate(takenRaw);
    var tz = parseOffset(str(exif, 0x9011)) ;
    if (tz == null) tz = parseOffset(str(exif, 0x9012));
    if (tz == null) tz = parseOffset(str(exif, 0x9010));
    if (tz == null && taken) tz = taken.offset;
    var instant = null;
    if (taken && tz != null) instant = localMs(taken) - tz * 60000;
    var gpsDate = parseDate(str(gps, 0x1D));
    var gpsTime = gps.get(0x07);
    if (gpsDate && gpsTime && Array.isArray(gpsTime.value) && gpsTime.value.length === 3) {
      var gt = gpsTime.value;
      var gpsMs = Date.UTC(gpsDate.y, gpsDate.mo - 1, gpsDate.d, gt[0], gt[1], gt[2]);
      if (instant == null) instant = gpsMs;
      if (tz == null && taken) tz = Math.round((localMs(taken) - gpsMs) / 900000) * 15; // 15-minute steps
    }
    if (taken) {
      when.push(F('Taken', formatLocal(taken), { note: partOfDay(taken.h), tone: 'warn' }));
      if (tz != null) when.push(F('Time zone', formatOffset(tz)));
      when.push(F('How long ago', instant != null ? ago(now - instant) : 'about ' + ago(now - localMs(taken))));
    }
    if (g && instant != null) {
      var dl = daylight(sunElevation(instant, g.lat, g.lon));
      when.push(F('Light outside', dl.value, { note: dl.note }));
    }
    var modRaw = str(ifd0, 0x0132) || xmpAll(report, 'xmp:ModifyDate') || raw.modified;
    var modified = parseDate(modRaw);
    if (taken && modified) {
      var gap = localMs(modified) - localMs(taken);
      if (modRaw.slice(-1) === 'Z' && tz != null) gap += tz * 60000; // PNG tIME is UTC
      if (gap > 120000) {
        when.push(F('Saved again', formatLocal(modified), { note: durationBetween(gap) + ' after it was taken: probably edited', tone: 'warn' }));
      }
    } else if (!taken && modified) {
      when.push(F('Last saved', formatLocal(modified)));
    }
    if (!g && tz != null && ZONES[String(tz)] && !where.length) {
      where.push(F('Rough region', 'Places like ' + ZONES[String(tz)], { note: 'guessed from the time zone (' + formatOffset(tz) + ') the device recorded' }));
    }

    // ---------- How it was shot ----------
    var exp = num(exif, 0x829A), fn = num(exif, 0x829D), iso = num(exif, 0x8827), focal = num(exif, 0x920A);
    var parts = [];
    if (exp) parts.push(exp >= 1 ? round(exp, 1) + ' s' : '1/' + Math.round(1 / exp) + ' s');
    if (fn) parts.push('f/' + round(fn, 1));
    if (iso) parts.push('ISO ' + iso);
    if (f35) parts.push(f35 + ' mm equiv.');
    else if (focal) parts.push(round(focal, 1) + ' mm');
    if (parts.length) shot.push(F('Settings', parts.join(' · ')));
    if (exp && fn && iso) {
      var ev = Math.log2((fn * fn) / exp) - Math.log2(iso / 100);
      var light = ev >= 14 ? 'Bright sunshine' : ev >= 11 ? 'Daylight, cloudy or in the shade' :
        ev >= 8 ? 'Bright indoors, or outside at dusk' : ev >= 5 ? 'Indoor lighting' : 'Dim light or night';
      shot.push(F('Brightness', light, { note: 'exposure value ' + round(ev, 1) }));
    }
    var flash = num(exif, 0x9209);
    if (flash != null && !(flash & 0x20)) shot.push(F('Flash', flash & 1 ? 'Fired' : 'Did not fire'));
    if (exp && exp >= 0.25) shot.push(F('Long exposure', 'Shutter open for ' + (exp >= 1 ? round(exp, 1) + ' s' : '1/' + Math.round(1 / exp) + ' s'), { note: 'night mode, or the camera was held very still' }));
    var scene = num(exif, 0xA406);
    if (scene === 1 || scene === 2 || scene === 3) shot.push(F('Scene mode', ENUMS[0xA406][scene]));
    var dz = num(exif, 0xA404);
    if (dz && dz > 1.05) shot.push(F('Digital zoom', round(dz, 1) + '×'));
    if (num(exif, 0xA403) === 1) shot.push(F('White balance', 'Set by hand'));

    // ---------- History & origin ----------
    var editors = [];
    if (sw && EDITORS.test(sw)) editors.push(sw);
    var tool = xmpAll(report, 'xmp:CreatorTool');
    if (tool && EDITORS.test(tool) && editors.indexOf(tool) < 0) editors.push(tool);
    raw.text.forEach(function (tx) { if (/^software$/i.test(tx.key) && editors.indexOf(tx.value) < 0) editors.push(tx.value); });
    editors.forEach(function (e) { history.push(F('Edited with', tidy(e, 80), { tone: 'warn' })); });
    var historyCount = 0;
    raw.xmp.forEach(function (x) { historyCount += (x.match(/stEvt:action/g) || []).length; });
    if (historyCount) history.push(F('Edit history', plural(historyCount, 'recorded step'), { tone: 'warn' }));

    // cropped or resized: compare the size the camera recorded with the real size
    var origW = num(exif, 0xA002), origH = num(exif, 0xA003);
    var w = raw.width || 0, h = raw.height || 0;
    if (!w && ctx.decoded) {
      w = ctx.decoded.width; h = ctx.decoded.height;
      var o = num(ifd0, 0x0112);
      if (o >= 5 && o <= 8) { var tmp = w; w = h; h = tmp; }
    }
    if (origW && origH && w && h && (origW !== w || origH !== h) && !(origW === h && origH === w)) {
      var sameShape = Math.abs(origW / origH - w / h) < 0.01;
      history.push(F(sameShape ? 'Resized' : 'Cropped', 'Camera recorded ' + origW + ' × ' + origH + ', file is ' + w + ' × ' + h,
        { tone: sameShape ? null : 'warn', note: sameShape ? null : 'the hidden thumbnail may still show the uncropped picture' }));
    }

    var sourceType = xmpAll(report, 'Iptc4xmpExt:DigitalSourceType') || xmpAll(report, 'plus:DigitalSourceType');
    var c2paText = raw.c2pa ? raw.c2pa.text : '';
    var st = /digitalsourcetype\/(\w+)/i.exec(sourceType) || /digitalsourcetype\/(\w+)/i.exec(c2paText);
    if (st && SOURCE_TYPES[st[1]]) history.push(F('Origin', SOURCE_TYPES[st[1]].value, { tone: SOURCE_TYPES[st[1]].tone, note: 'from a label inside the file' }));
    if (raw.c2pa) {
      var mentions = AI_NAMES.filter(function (a) { return a[1].test(c2paText); }).map(function (a) { return a[0]; });
      history.push(F('Content Credentials', 'Present (' + Meta.formatBytes(raw.c2pa.size) + ')', {
        note: mentions.length ? 'mentions ' + mentions.join(', ') : 'a signed record of how it was made or edited',
        tone: 'warn'
      }));
    }
    var aiText = raw.text.filter(function (tx) { return AI_TEXT_KEYS.test(tx.key); });
    if (aiText.length) {
      var gen = /comfy|"class_type"/i.test(aiText.map(function (x) { return x.value; }).join(' ')) ? 'ComfyUI' :
        /novelai/i.test(JSON.stringify(raw.text)) ? 'NovelAI' : 'Stable Diffusion-style generator';
      var prompt = aiText[0].key.toLowerCase() === 'parameters' ? aiText[0].value.split(/\n(Negative prompt|Steps):/)[0] : '';
      history.push(F('Made with AI', gen, { tone: 'warn', note: prompt ? 'prompt: “' + tidy(prompt, 140) + '”' : 'generator settings are stored in the file' }));
    }
    var userComment = Meta.decodeUserComment(exif.get(0x9286)).trim();
    if (/^screenshot$/i.test(userComment) || (st && st[1] === 'screenCapture') || /screen ?shot|screen_?capture|capture d.?[ée]cran|bildschirmfoto/i.test(ctx.fileName || '')) {
      history.push(F('Screenshot', 'Looks like a screenshot'));
    }
    var fb = raw.iptc.filter(function (x) { return x.ds === 40 && /^FBMD/.test(x.value); })[0];
    if (fb) history.push(F('Facebook', 'Downloaded from Facebook', { tone: 'warn', note: 'Facebook adds a tracking code: ' + tidy(fb.value, 40) }));
    [['Embedded thumbnail', 'Hidden thumbnail'], ['Hidden data after the image', 'Hidden extra data'],
      ['Multi-picture data', 'Extra images'], ['Hidden extra image', 'Hidden extra image'], ['Motion photo', 'Motion photo']].forEach(function (pair) {
      var v = itemValue(report, pair[0]);
      if (v) history.push(F(pair[1], v, { tone: 'warn' }));
    });
    var hasMeta = raw.tiff.length || raw.xmp.length || raw.iptc.length || raw.text.length || raw.c2pa;
    if (!hasMeta) {
      history.push(F('Hidden data', 'None', { note: 'already cleaned, or sent through a messaging app or social network, which remove it' }));
    }

    // ---------- People & notes ----------
    ['Author', 'Copyright', 'Title', 'Description', 'Caption', 'Subject', 'Keywords', 'Comment'].forEach(function (label) {
      report.items.forEach(function (it) {
        if (it.label === label && !(label === 'Comment' && /^screenshot$/i.test(it.value))) people.push(F(label, it.value, { tone: 'warn' }));
      });
    });
    raw.text.forEach(function (tx) {
      if (!AI_TEXT_KEYS.test(tx.key) && !/^(author|comment|title|description|copyright|software|jpeg comment)$/i.test(tx.key) && tx.value) {
        people.push(F(tx.key, tidy(tx.value, 140), { tone: 'warn' }));
      }
    });

    // ---------- File ----------
    file.push(F('Type', FORMAT_NAMES[report.format] || report.format));
    var dw = w, dh = h;
    var orient = num(ifd0, 0x0112);
    if (orient >= 5 && orient <= 8 && raw.width) { dw = h; dh = w; }
    var mp = dw * dh / 1e6;
    if (dw && dh) file.push(F('Size', dw + ' × ' + dh + ' px', { note: (mp < 0.1 ? 'under 0.1' : round(mp, 1)) + ' megapixels · ' + (dw > dh ? 'landscape' : dw < dh ? 'portrait' : 'square') }));
    if (ctx.fileSize) file.push(F('File size', Meta.formatBytes(ctx.fileSize)));
    if (report.format === 'jpeg') {
      var q = jpegQuality(raw.quant);
      if (q) {
        file.push(F('Compression', 'Quality about ' + q, {
          note: q < 85 && dev ? 'phones save at 90 or more, so it may have been re-saved by an app or website' : null
        }));
      }
    }
    var profile = itemValue(report, 'Colour profile');
    if (profile) file.push(F('Colour profile', profile));

    // ---------- Headline ----------
    var reveals = [];
    if (g || where.some(function (f) { return f.tone === 'danger'; })) reveals.push('where');
    if (taken) reveals.push('when');
    if (dev) reveals.push(dev.kind === 'Camera' ? 'with which camera' : 'with which ' + dev.kind.toLowerCase());
    var headline;
    if (reveals.length) {
      var list = reveals.length > 1 ? reveals.slice(0, -1).join(', ') + ' and ' + reveals[reveals.length - 1] : reveals[0];
      headline = { tone: reveals[0] === 'where' ? 'danger' : 'warn', text: 'Reveals ' + list + ' it was taken.' };
    } else if (history.some(function (f) { return f.tone === 'warn'; }) || people.length) {
      headline = { tone: 'warn', text: 'No place or date, but it still carries some details.' };
    } else {
      headline = { tone: 'ok', text: 'This photo carries no hidden details about you.' };
    }
    // What the hidden pictures showed (worked out by the page, which can decode them)
    var pics = ctx.pictures || {};
    var also = [];
    if (pics.cropped) also.push('Its hidden preview shows it before it was cropped.');
    else if (pics.edited) also.push('Its hidden preview shows it before it was edited.');
    if (pics.video) also.push('It also hides a video clip.');
    if (also.length) {
      var tone = pics.cropped || headline.tone === 'danger' ? 'danger' : 'warn';
      headline = headline.tone === 'ok'
        ? { tone: tone, text: also.join(' ').replace('It also hides', 'It hides') }
        : { tone: tone, text: headline.text + ' ' + also.join(' ') };
    }

    var sections = [
      { id: 'where', title: 'Where', facts: where },
      { id: 'when', title: 'When', facts: when },
      { id: 'device', title: 'Device', facts: device },
      { id: 'shot', title: 'How it was taken', facts: shot },
      { id: 'history', title: 'History & origin', facts: history },
      { id: 'people', title: 'People & notes', facts: people },
      { id: 'file', title: 'File', facts: file }
    ].filter(function (s) { return s.facts.length; });

    var rawGroups = rawDetails(report, ctx, dw, dh);
    var rawCount = rawGroups.reduce(function (n, gr) { return n + gr.rows.length; }, 0);
    return { headline: headline, sections: sections, raw: rawGroups, rawCount: rawCount };
  }

  // ---------------------------------------------------------------------------
  // "All details": every raw tag, readable
  // ---------------------------------------------------------------------------

  function fmtNumber(n) {
    if (!isFinite(n)) return String(n);
    return Number.isInteger(n) ? String(n) : String(round(n, 4));
  }

  function rawValue(tag, entry) {
    var v = entry.value;
    if (typeof v === 'string') return tidy(v, 300);
    if (Array.isArray(v)) {
      var s = v.map(fmtNumber).join(', ');
      if (ENUMS[tag] && v.length === 1 && ENUMS[tag][v[0]]) s += ' (' + ENUMS[tag][v[0]] + ')';
      if (tag === 0x9209 && v.length === 1) s += ' (' + (v[0] & 0x20 ? 'no flash' : v[0] & 1 ? 'fired' : 'did not fire') + ')';
      return s;
    }
    if (v && v.bytes) {
      if (tag >= 0x9C9B && tag <= 0x9C9F) return tidy(Meta.decodeXp(entry), 300);
      if (tag === 0x9286) return tidy(Meta.decodeUserComment(entry), 300) || '(empty)';
      var b = v.bytes;
      if (b.length <= 8 && tag === 0x00) return Array.prototype.join.call(b, '.');
      var printable = b.length <= 64 && b.length > 0 && Array.prototype.every.call(b, function (c) { return (c >= 32 && c < 127) || c === 0; });
      if (printable) return tidy(String.fromCharCode.apply(null, b), 300);
      if (b.length <= 4) return Array.prototype.join.call(b, ', ');
      return '(' + Meta.formatBytes(b.length) + ' of binary data)';
    }
    return '(' + entry.count + ' values)';
  }

  function tiffRows(tags, names, skip) {
    var rows = [];
    tags.forEach(function (entry, tag) {
      if (skip && skip[tag]) return;
      var name = names[tag] || 'Tag 0x' + tag.toString(16).toUpperCase().padStart(4, '0');
      rows.push({ name: name, value: rawValue(tag, entry) });
    });
    return rows;
  }

  function xmpRows(xml) {
    var rows = [], seen = {};
    function push(prefix, name, value) {
      if (/^(xmlns|rdf|x|xml|stEvt|stRef)$/.test(prefix)) return;
      var key = prefix + ':' + name;
      if (seen[key]) return;
      seen[key] = true;
      value = value.length > 300 ? '(' + Meta.formatBytes(value.length) + ' of data)' : tidy(value, 300);
      rows.push({ name: key, value: value || '(empty)' });
    }
    var m, re = /\s([A-Za-z][\w.\-]*):([A-Za-z][\w.\-]*)\s*=\s*"([^"]*)"/g;
    while ((m = re.exec(xml))) push(m[1], m[2], m[3]);
    re = /<([A-Za-z][\w.\-]*):([A-Za-z][\w.\-]*)(?:\s[^>]*)?>\s*<rdf:(?:Seq|Bag|Alt)[^>]*>([\s\S]*?)<\/rdf:(?:Seq|Bag|Alt)>/g;
    while ((m = re.exec(xml))) {
      var items = [], li, lre = /<rdf:li(?:\s[^>]*)?>([^<]*)<\/rdf:li>/g;
      while ((li = lre.exec(m[3]))) items.push(li[1].trim());
      if (items.length) push(m[1], m[2], items.join(', '));
    }
    re = /<([A-Za-z][\w.\-]*):([A-Za-z][\w.\-]*)(?:\s[^>]*)?>([^<]+)<\/\1:\2>/g;
    while ((m = re.exec(xml))) push(m[1], m[2], m[3].trim());
    return rows;
  }

  function rawDetails(report, ctx, w, h) {
    var raw = report.raw, groups = [];
    var fileRows = [{ name: 'Format', value: FORMAT_NAMES[report.format] || report.format }];
    if (w && h) fileRows.push({ name: 'Dimensions', value: w + ' × ' + h });
    if (ctx.fileSize) fileRows.push({ name: 'File size', value: Meta.formatBytes(ctx.fileSize) + ' (' + ctx.fileSize + ' bytes)' });
    if (ctx.fileName) fileRows.push({ name: 'File name', value: ctx.fileName });
    groups.push({ group: 'File', rows: fileRows });
    if (!raw) return groups;

    raw.tiff.forEach(function (t) {
      var skip = { 0x8769: 1, 0x8825: 1, 0xA005: 1 };
      var rows = tiffRows(t.ifd0, IFD0_NAMES, skip).concat(tiffRows(t.exif, EXIF_NAMES, skip));
      if (rows.length) groups.push({ group: 'EXIF', rows: rows });
      if (t.gps.size) groups.push({ group: 'GPS', rows: tiffRows(t.gps, GPS_NAMES) });
      if (t.ifd1.size) groups.push({ group: 'Thumbnail', rows: tiffRows(t.ifd1, IFD0_NAMES) });
    });
    raw.xmp.forEach(function (x) {
      var rows = xmpRows(x);
      if (rows.length) groups.push({ group: 'XMP', rows: rows });
    });
    if (raw.iptc.length) {
      groups.push({ group: 'IPTC', rows: raw.iptc.map(function (x) {
        return { name: IPTC_NAMES[x.ds] || 'Dataset 2:' + x.ds, value: tidy(x.value, 300) };
      }) });
    }
    if (raw.text.length) {
      groups.push({ group: 'Text', rows: raw.text.map(function (x) {
        return { name: x.key, value: x.value.length > 600 ? tidy(x.value, 600) : tidy(x.value, 600) };
      }) });
    }
    if (raw.c2pa) {
      var mentions = AI_NAMES.filter(function (a) { return a[1].test(raw.c2pa.text); }).map(function (a) { return a[0]; });
      groups.push({ group: 'Content Credentials', rows: [
        { name: 'Size', value: Meta.formatBytes(raw.c2pa.size) },
        { name: 'Mentions', value: mentions.join(', ') || 'no known AI tools' }
      ] });
    }
    if (raw.trailing) groups.push({ group: 'After the image', rows: [{ name: raw.trailing.kind, value: Meta.formatBytes(raw.trailing.size) }] });
    if (raw.structure.length) {
      groups.push({ group: 'File structure', rows: raw.structure.map(function (s) {
        return { name: s.name + (s.count > 1 ? ' ×' + s.count : ''), value: Meta.formatBytes(s.size) };
      }) });
    }
    return groups;
  }

  /** Plain-text version of the whole analysis, for the Copy button. */
  function toText(result, title) {
    var lines = [];
    if (title) lines.push(title, '');
    lines.push(result.headline.text, '');
    result.sections.forEach(function (s) {
      lines.push(s.title.toUpperCase());
      s.facts.forEach(function (f) { if (!f.pending) lines.push('  ' + f.label + ': ' + f.value + (f.note ? ' (' + f.note + ')' : '')); });
      lines.push('');
    });
    lines.push('ALL DETAILS');
    result.raw.forEach(function (gr) {
      lines.push('  [' + gr.group + ']');
      gr.rows.forEach(function (r) { lines.push('  ' + r.name + ': ' + r.value); });
    });
    return lines.join('\n');
  }

  return {
    analyze: analyze,
    toText: toText,
    sunElevation: sunElevation,
    jpegQuality: jpegQuality,
    parseDate: parseDate,
    deviceInfo: deviceInfo,
    lensInfo: lensInfo
  };
});
