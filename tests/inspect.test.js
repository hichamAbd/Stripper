'use strict';
// Inspect mode: what the app deduces from a photo's hidden data.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const Meta = require('../js/metadata.js');
const Inspect = require('../js/inspect.js');
const Places = require('../js/places.js');

const fixture = (name) => new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', name)));
const NOW = Date.UTC(2026, 11, 17, 12, 0, 0); // fixed "today" so "40 days ago" is stable

// Three made-up places around the fixtures' fake location (the Eiffel Tower).
Places.useData({
  countries: { FR: 'France' },
  regions: ['FR\tÎle-de-France'],
  places: ['Paris\t488534\t23488\t0\t2139', 'Montmartre\t488867\t23431\t0\t30', 'Issy-les-Moulineaux\t488210\t22772\t0\t61'].join('\n')
});

function analyze(bytes, ctx) {
  return Inspect.analyze(Meta.scan(bytes), Object.assign({ now: NOW, places: Places }, ctx));
}
const section = (result, id) => result.sections.find((s) => s.id === id) || { facts: [] };
const fact = (result, id, label) => section(result, id).facts.find((f) => f.label === label);

// ---------- tiny file builders for edge cases ----------

const u16 = (n) => [n & 255, (n >> 8) & 255];
const u32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const ascii = (s) => [...Buffer.from(s, 'latin1')];

/** Little-endian TIFF block with IFD0 and an Exif IFD. Entries: [tag, type, value] (2 = text, 3 = short, 4 = long). */
function tiff(ifd0, exif) {
  function ifd(entries, start) {
    const out = [...u16(entries.length)], data = [];
    let dataAt = start + 2 + entries.length * 12 + 4;
    for (const [tag, type, value] of entries) {
      out.push(...u16(tag), ...u16(type));
      if (type === 2) {
        const b = ascii(value + '\0');
        out.push(...u32(b.length));
        if (b.length <= 4) out.push(...b, ...new Array(4 - b.length).fill(0));
        else { out.push(...u32(dataAt)); data.push(...b); if (b.length % 2) data.push(0); dataAt = start + 2 + entries.length * 12 + 4 + data.length; }
      } else if (type === 3) out.push(...u32(1), ...u16(value), 0, 0);
      else out.push(...u32(1), ...u32(value));
    }
    return out.concat(u32(0), data);
  }
  const first = ifd(ifd0.concat([[0x8769, 4, 0]]), 8);
  const exifAt = 8 + first.length;
  const head = ifd(ifd0.concat([[0x8769, 4, exifAt]]), 8);
  return ['I'.charCodeAt(0), 'I'.charCodeAt(0), 42, 0, ...u32(8), ...head, ...ifd(exif, exifAt)];
}

const segment = (marker, payload) => [0xFF, marker, ((payload.length + 2) >> 8) & 255, (payload.length + 2) & 255, ...payload];

function jpeg({ exif, xmp, iptc, width = 100, height = 100 }) {
  const parts = [0xFF, 0xD8];
  if (exif) parts.push(...segment(0xE1, [...ascii('Exif\0\0'), ...exif]));
  if (xmp) parts.push(...segment(0xE1, [...ascii('http://ns.adobe.com/xap/1.0/\0'), ...Buffer.from(xmp, 'utf8')]));
  if (iptc) {
    const data = [];
    for (const [ds, value] of iptc) { const v = ascii(value); data.push(0x1C, 2, ds, (v.length >> 8) & 255, v.length & 255, ...v); }
    if (data.length % 2) data.push(0);
    parts.push(...segment(0xED, [...ascii('Photoshop 3.0\0'), ...ascii('8BIM'), 0x04, 0x04, 0, 0, ...u32(data.length).reverse(), ...data]));
  }
  parts.push(...segment(0xC0, [8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0]));
  parts.push(0xFF, 0xD9);
  return new Uint8Array(parts);
}

function png(texts) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), Buffer.from(data)]);
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(64, 0); ihdr.writeUInt32BE(64, 4); ihdr[8] = 8; ihdr[9] = 2;
  return new Uint8Array(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', ihdr),
    ...texts.map(([k, v]) => chunk('tEXt', Buffer.from(k + '\0' + v, 'latin1'))), chunk('IEND', Buffer.alloc(0))
  ]));
}

// ---------- tests ----------

test('photo with GPS: where, when and which phone, in plain words', () => {
  const r = analyze(fixture('gps.jpg'), { fileName: 'gps.jpg', fileSize: 4030 });
  assert.equal(r.headline.tone, 'danger');
  assert.match(r.headline.text, /where, when and with which phone/);

  assert.equal(fact(r, 'where', 'Near').value, '4.0 km west of Paris');
  assert.equal(fact(r, 'where', 'Near').note, 'Paris, Île-de-France, France');
  const coords = fact(r, 'where', 'Coordinates');
  assert.match(coords.value, /48\.85809° N, 2\.29450° E/);
  assert.equal(coords.copy, '48.85809, 2.29450');
  assert.deepEqual(coords.action, { type: 'maps', lat: coords.action.lat, lon: coords.action.lon });
  assert.ok(Math.abs(coords.action.lat - 48.858092) < 1e-5 && Math.abs(coords.action.lon - 2.2945) < 1e-5);

  assert.equal(fact(r, 'when', 'Taken').value, 'Saturday 7 November 2026 at 18:30');
  assert.equal(fact(r, 'when', 'Time zone').value, 'UTC+01:00');
  assert.equal(fact(r, 'when', 'How long ago').value, '40 days ago');
  assert.equal(fact(r, 'when', 'Light outside').value, 'Dark: it was night');

  assert.equal(fact(r, 'device', 'Phone').value, 'Apple iPhone 15 Pro');
  assert.equal(fact(r, 'device', 'Software').value, 'iOS 18.1');
  assert.equal(fact(r, 'device', 'Camera serial number').value, 'SN-0042-TEST');
  assert.equal(fact(r, 'file', 'Compression').value, 'Quality about 90');
  assert.equal(fact(r, 'people', 'Author').value, 'Jane Doe');
});

test('while the town list loads, "Near" says so; without GPS there is no place', () => {
  const pending = Inspect.analyze(Meta.scan(fixture('gps.jpg')), { now: NOW, placesPending: true });
  const near = fact(pending, 'where', 'Near');
  assert.ok(near.pending);
  assert.equal(fact(pending, 'where', 'Coordinates').tone, 'danger');

  const plain = analyze(fixture('plain.jpg'));
  assert.equal(plain.headline.tone, 'ok');
  assert.equal(section(plain, 'where').facts.length, 0);
  assert.equal(fact(plain, 'history', 'Hidden data').value, 'None');
});

test('"All details" lists every tag with a readable name, and Copy everything includes them', () => {
  const r = analyze(fixture('gps.jpg'), { fileName: 'gps.jpg' });
  const rows = r.raw.flatMap((g) => g.rows);
  assert.equal(r.rawCount, rows.length);
  const groups = r.raw.map((g) => g.group);
  for (const g of ['EXIF', 'GPS', 'XMP', 'IPTC']) assert.ok(groups.includes(g), `missing group ${g}: ${groups}`);
  assert.ok(rows.some((x) => x.name === 'Camera serial number' && x.value === 'SN-0042-TEST'));
  assert.ok(!rows.some((x) => /^0x|^Tag /.test(x.name) && /Make|Model/.test(x.value)), 'well-known tags have names');

  const text = Inspect.toText(r, 'gps.jpg');
  assert.match(text, /^gps\.jpg/);
  assert.match(text, /Coordinates: 48\.85809° N/);
  assert.match(text, /ALL DETAILS/);
  assert.match(text, /SN-0042-TEST/);
});

test('history: AI label, edit history, editing app, Facebook code and cropping', () => {
  const xmp = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" ' +
    'xmlns:stEvt="http://ns.adobe.com/xap/1.0/sType/ResourceEvent#" xmp:CreatorTool="Adobe Photoshop 26.0" ' +
    'Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia">' +
    '<xmpMM:History><rdf:Seq><rdf:li stEvt:action="created"/><rdf:li stEvt:action="saved"/></rdf:Seq></xmpMM:History>' +
    '</rdf:Description></rdf:RDF></x:xmpmeta>';
  const bytes = jpeg({
    exif: tiff([[0x010F, 2, 'Apple'], [0x0110, 2, 'iPhone 13']], [[0xA002, 4, 4032], [0xA003, 4, 3024]]),
    xmp,
    iptc: [[40, 'FBMD0a000a6c0300001e0c0000']],
    width: 100,
    height: 100
  });
  const r = analyze(bytes);
  assert.equal(fact(r, 'history', 'Origin').value, 'Labelled as made with AI');
  assert.equal(fact(r, 'history', 'Edit history').value, '2 recorded steps');
  assert.equal(fact(r, 'history', 'Edited with').value, 'Adobe Photoshop 26.0');
  assert.equal(fact(r, 'history', 'Facebook').value, 'Downloaded from Facebook');
  const crop = fact(r, 'history', 'Cropped');
  assert.equal(crop.value, 'Camera recorded 4032 × 3024, file is 100 × 100');
  assert.equal(crop.tone, 'warn');
  assert.equal(fact(r, 'device', 'Phone').value, 'Apple iPhone 13');
});

test('same shape but smaller is "Resized", not "Cropped"', () => {
  const r = analyze(jpeg({ exif: tiff([], [[0xA002, 4, 4000], [0xA003, 4, 3000]]), width: 400, height: 300 }));
  assert.ok(fact(r, 'history', 'Resized'));
  assert.equal(fact(r, 'history', 'Cropped'), undefined);
});

test('AI image generators: prompt found in PNG text', () => {
  const r = analyze(png([['parameters', 'a red bicycle by the sea\nNegative prompt: blurry\nSteps: 20, Sampler: Euler']]));
  const ai = fact(r, 'history', 'Made with AI');
  assert.equal(ai.value, 'Stable Diffusion-style generator');
  assert.match(ai.note, /a red bicycle by the sea/);
  const comfy = analyze(png([['prompt', '{"3":{"class_type":"KSampler"}}']]));
  assert.equal(fact(comfy, 'history', 'Made with AI').value, 'ComfyUI');
});

test('screenshots are recognised from the file name', () => {
  const r = analyze(fixture('plain.jpg'), { fileName: 'Screenshot 2026-12-01 at 10.02.11.png' });
  assert.equal(fact(r, 'history', 'Screenshot').value, 'Looks like a screenshot');
});

test('sun position: day, night and the equinox', () => {
  const noonEquator = Inspect.sunElevation(Date.UTC(2026, 2, 20, 12, 0), 0, 0);
  assert.ok(noonEquator > 85, `equinox noon at the equator: ${noonEquator}`);
  const parisSummer = Inspect.sunElevation(Date.UTC(2026, 5, 21, 11, 50), 48.86, 2.35);
  assert.ok(parisSummer > 60 && parisSummer < 68, `Paris midsummer noon: ${parisSummer}`);
  const parisWinterNight = Inspect.sunElevation(Date.UTC(2026, 11, 21, 23, 0), 48.86, 2.35);
  assert.ok(parisWinterNight < -50, `Paris winter midnight: ${parisWinterNight}`);
});

test('JPEG quality from the quantisation table', () => {
  assert.equal(Inspect.jpegQuality([64]), 100); // every value 1
  assert.equal(Inspect.jpegQuality(null), null);
  assert.equal(Inspect.jpegQuality(Meta.scan(fixture('gps.jpg')).raw.quant), 90);
});

test('devices and lenses', () => {
  assert.deepEqual(Inspect.deviceInfo('samsung', 'SM-S918B'),
    { kind: 'Phone', name: 'Samsung Galaxy S23 Ultra', note: 'model code SM-S918B', isPhone: true });
  assert.equal(Inspect.deviceInfo('NIKON CORPORATION', 'NIKON Z 6').kind, 'Camera');
  assert.equal(Inspect.deviceInfo('Apple', 'iPad Air').kind, 'Tablet');
  assert.equal(Inspect.deviceInfo('', ''), null);

  assert.equal(Inspect.lensInfo('iPhone 15 Pro front TrueDepth camera 2.69mm f/1.9', 23, true), 'Front camera: a selfie');
  assert.equal(Inspect.lensInfo('', 13, true), 'Ultra-wide camera (0.5×)');
  assert.equal(Inspect.lensInfo('', 26, true), 'Main camera (1×)');
  assert.equal(Inspect.lensInfo('', 77, true), 'Zoom: about 3×');
  assert.equal(Inspect.lensInfo('', 50, false), 'Standard lens (50 mm)');
});

test('dates', () => {
  assert.deepEqual(Inspect.parseDate('2026:11:07 18:30:12'), { y: 2026, mo: 11, d: 7, h: 18, mi: 30, s: 12, offset: null });
  assert.equal(Inspect.parseDate('2026-11-07T18:30:12+01:00').offset, 60);
  assert.equal(Inspect.parseDate('2026-11-07T18:30:12Z').offset, 0);
  assert.equal(Inspect.parseDate('0000:00:00 00:00:00'), null);
  assert.equal(Inspect.parseDate('nonsense'), null);
});

test('never throws on broken or empty files', () => {
  const samples = [new Uint8Array(0), new Uint8Array([0xFF, 0xD8]), fixture('gps.jpg').slice(0, 300), png([]), new Uint8Array(500).fill(7)];
  for (const s of samples) {
    const r = Inspect.analyze(Meta.scan(s), { now: NOW });
    assert.ok(r.headline && Array.isArray(r.sections) && Array.isArray(r.raw));
  }
});

test('the headline mentions a preview from before cropping and a hidden video', () => {
  const report = Meta.scan(fixture('gps.jpg'));
  const cropped = Inspect.analyze(report, { now: NOW, pictures: { cropped: true, video: true } });
  assert.equal(cropped.headline.tone, 'danger');
  assert.match(cropped.headline.text, /it was taken\. Its hidden preview shows it before it was cropped\. It also hides a video clip\.$/);

  const plain = Inspect.analyze(Meta.scan(fixture('plain.jpg')), { now: NOW, pictures: { edited: true } });
  assert.equal(plain.headline.tone, 'warn');
  assert.equal(plain.headline.text, 'Its hidden preview shows it before it was edited.');

  const video = Inspect.analyze(Meta.scan(fixture('plain.jpg')), { now: NOW, pictures: { video: true } });
  assert.equal(video.headline.text, 'It hides a video clip.');
});
