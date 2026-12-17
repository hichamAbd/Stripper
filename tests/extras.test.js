'use strict';
// Hidden pictures: previews, depth and HDR maps, portrait originals and motion-photo video.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Meta = require('../js/metadata.js');
const Extras = require('../js/extras.js');

const fixture = (name) => new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', name)));
const kinds = (items) => items.map((x) => x.kind);
const isJpeg = (b) => b[0] === 0xFF && b[1] === 0xD8 && b[b.length - 2] === 0xFF && b[b.length - 1] === 0xD9;

test('cropped photo: the EXIF and Photoshop previews are found whole', () => {
  const items = Extras.extract(fixture('cropped.jpg'));
  assert.deepEqual(kinds(items), ['thumbnail', 'photoshop']);
  for (const x of items) {
    assert.equal(x.mime, 'image/jpeg');
    assert.ok(isJpeg(x.bytes), `${x.kind} is a complete JPEG`);
    assert.deepEqual([x.width, x.height], [160, 120]);
    assert.equal(x.compare, true);
  }
  assert.equal(items[0].label, 'Hidden preview');
  assert.equal(items[0].source, 'EXIF');
});

test('sideways photo: the preview has no rotation flag of its own, so the page must turn it', () => {
  const [thumb] = Extras.extract(fixture('edited.jpg'));
  assert.equal(thumb.kind, 'thumbnail');
  assert.deepEqual([thumb.width, thumb.height], [120, 160]); // stored sideways, like the photo
  assert.equal(thumb.ownOrientation, false);
});

test('motion photo: the video and the HDR brightness map, each found once', () => {
  const items = Extras.extract(fixture('motion.jpg'));
  assert.deepEqual(kinds(items), ['video', 'gainmap']);
  const [video, gain] = items;
  assert.equal(video.mime, 'video/mp4');
  assert.equal(Buffer.from(video.bytes.subarray(4, 8)).toString('latin1'), 'ftyp');
  assert.ok(Math.abs(video.duration - 1) < 0.05, `duration ${video.duration}`);
  assert.equal(video.label, 'Motion photo video');
  assert.ok(isJpeg(gain.bytes));
  assert.deepEqual([gain.width, gain.height], [60, 45]);
  assert.equal(gain.source, 'Multi-picture index');
  // the video is the last thing in the file
  const file = fixture('motion.jpg');
  assert.equal(video.bytes.byteOffset + video.bytes.length, file.byteOffset + file.length);
});

test('portrait blur: sharp original and depth map from extended XMP, plus the app preview', () => {
  const items = Extras.extract(fixture('portrait.jpg'));
  assert.deepEqual(kinds(items), ['editor', 'original', 'depth']);
  const original = items[1];
  assert.equal(original.label, 'Original before the blur');
  assert.equal(original.source, 'Extended XMP');
  assert.deepEqual([original.width, original.height], [240, 180]);
  assert.ok(isJpeg(original.bytes));
  assert.deepEqual([items[2].width, items[2].height], [120, 90]);
  assert.ok(isJpeg(items[0].bytes), 'base64 with line breaks decodes');
});

test('photos without hidden pictures give nothing, and a fake video is ignored', () => {
  assert.deepEqual(Extras.extract(fixture('plain.jpg')), []);
  assert.deepEqual(Extras.extract(fixture('gps.jpg')), []); // its "video" is just a header, not a playable clip
  assert.deepEqual(Extras.extract(fixture('text.png')), []);
  assert.deepEqual(Extras.extract(fixture('exif.webp')), []);
});

test('a clean copy has no hidden pictures left', () => {
  for (const name of ['cropped.jpg', 'edited.jpg', 'motion.jpg', 'portrait.jpg']) {
    assert.deepEqual(Extras.extract(Meta.sanitize(fixture(name))), [], name);
  }
});

test('never throws on cut-off or corrupted files', () => {
  for (const name of ['cropped.jpg', 'motion.jpg', 'portrait.jpg']) {
    const full = fixture(name);
    for (let cut = 0; cut < full.length; cut += 97) {
      assert.ok(Array.isArray(Extras.extract(full.slice(0, cut))));
    }
    const noisy = full.slice();
    for (let i = 20; i < noisy.length; i += 53) noisy[i] ^= 0x5A;
    assert.ok(Array.isArray(Extras.extract(noisy)));
  }
  assert.deepEqual(Extras.extract(new Uint8Array(0)), []);
});
