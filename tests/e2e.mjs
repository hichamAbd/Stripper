// End-to-end check in a real browser.
//
//   npm i --no-save playwright && npx playwright install chromium   (once)
//   npm run test:e2e
//
// Serves the site locally, uploads the fixtures, downloads every cleaned file
// and verifies it: no metadata left, new checksum, correct orientation, and
// no network requests to anywhere but the local server. Then checks Inspect
// mode, Check for updates, the Install button and offline use.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const Meta = require('../js/metadata.js');
const Extras = require('../js/extras.js');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtures = path.join(root, 'tests', 'fixtures');

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json'
};
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const file = path.join(root, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function jpegSize(b) {
  let i = 2;
  while (i < b.length) {
    const m = b[i + 1];
    const len = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xC0 && m <= 0xC3) return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
    i += 2 + len;
  }
  return null;
}

const browser = await chromium.launch();
let failed = false;
try {
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 900, height: 1200 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  const requests = [];
  const errors = [];
  page.on('request', (r) => requests.push(r.url()));
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(origin + '/');

  // The browser must accept the manifest (home-screen name and icons) despite the strict CSP
  const cdp = await context.newCDPSession(page);
  const manifest = await cdp.send('Page.getAppManifest');
  assert.ok(manifest.url.endsWith('/manifest.webmanifest'), 'manifest not found');
  assert.deepEqual(manifest.errors, [], 'manifest errors');
  for (const icon of JSON.parse(manifest.data).icons) {
    const res = await page.request.get(new URL(icon.src, manifest.url).href);
    assert.equal(res.headers()['content-type'], 'image/png', icon.src);
  }
  console.log('  ✓ manifest and home-screen icons load');

  const names = ['gps.jpg', 'rotated.jpg', 'text.png', 'exif.webp', 'plain.jpg'];
  await page.setInputFiles('#file-input', names.map((n) => path.join(fixtures, n)));
  await page.setInputFiles('#file-input', [path.join(fixtures, 'gps.jpg')]); // same photo again
  const all = [...names, 'gps.jpg'];

  await page.waitForFunction((n) => document.querySelectorAll('.card.is-done').length === n, all.length, { timeout: 30000 });

  const cards = page.locator('.card');
  const firstText = await cards.nth(0).innerText();
  assert.match(firstText, /reveals where it was taken/);
  assert.match(firstText, /48\.85809° N, 2\.29450° E/);
  assert.match(firstText, /SN-0042-TEST/);
  assert.match(firstText, /All removed/);
  assert.match(firstText, /Open in Apple Maps/);
  assert.match(await cards.nth(0).locator('a.maplink').getAttribute('href'), /^https:\/\/maps\.apple\.com\/\?ll=48\.858092,2\.294500&/);
  assert.match(await cards.nth(0).locator('.town').innerText(), /France\)$/);
  assert.match(await cards.nth(4).innerText(), /No hidden details found/);

  const outHashes = [];
  for (let i = 0; i < all.length; i++) {
    const card = cards.nth(i);
    const [dl] = await Promise.all([page.waitForEvent('download'), card.locator('a.download').click()]);
    const bytes = new Uint8Array(fs.readFileSync(await dl.path()));
    const original = fs.readFileSync(path.join(fixtures, all[i]));
    const report = Meta.scan(bytes);
    const left = report.items.filter((x) => x.severity !== 'info');

    assert.deepEqual(left, [], `${all[i]}: metadata left: ${JSON.stringify(left)}`);
    assert.notEqual(sha(bytes), sha(original), `${all[i]}: checksum unchanged`);
    assert.match(dl.suggestedFilename(), /^photo-[0-9a-f]{8}\.(jpg|png|webp)$/);
    outHashes.push(sha(bytes));
    console.log(`  ✓ ${all[i].padEnd(12)} → ${dl.suggestedFilename().padEnd(20)} ${original.length} → ${bytes.length} bytes, ` +
      `${report.items.length ? report.items.map((x) => x.label).join(', ') : 'nothing'} left`);

    if (all[i] === 'rotated.jpg') {
      // stored 120×60 with "rotate 90°" flag → the clean copy must be 60×120 pixels
      assert.deepEqual(jpegSize(bytes), { width: 60, height: 120 });
    }
    if (all[i] === 'text.png') assert.equal(Meta.detectFormat(bytes), 'png');
    if (all[i] === 'exif.webp') assert.equal(Meta.detectFormat(bytes), 'webp');
  }
  assert.notEqual(outHashes[0], outHashes[5], 'cleaning the same photo twice must give different checksums');
  console.log('  ✓ same photo cleaned twice → two different checksums');

  // Download all → zip
  const [zipDl] = await Promise.all([page.waitForEvent('download'), page.click('#download-all')]);
  const zip = fs.readFileSync(await zipDl.path());
  assert.equal(zip.readUInt32LE(zip.length - 22), 0x06054b50);
  assert.equal(zip.readUInt16LE(zip.length - 12), all.length);
  console.log(`  ✓ zip with ${all.length} photos`);

  // Changing an option re-cleans: max size 1280 has no effect on tiny files, so use PNG output
  await page.locator('details.options summary').click();
  await page.selectOption('#opt-format', 'png');
  await page.waitForFunction(() => [...document.querySelectorAll('.card.is-done code')].filter((c) => /\.png$/.test(c.textContent)).length === 6, null, { timeout: 30000 });
  console.log('  ✓ options re-clean existing photos');

  // ---------- Inspect mode ----------
  await page.click('#mode-inspect');
  assert.equal(await page.getAttribute('body', 'data-mode'), 'inspect');
  assert.ok(!(await page.locator('#results').isVisible()), 'clean results hidden in Inspect mode');
  await page.setInputFiles('#file-input', ['gps.jpg', 'plain.jpg', 'text.png'].map((n) => path.join(fixtures, n)));
  await page.waitForFunction(() => document.querySelectorAll('.inspect-card.is-done').length === 3 && !document.querySelector('.is-pending'), null, { timeout: 30000 });
  const inspected = page.locator('.inspect-card');
  const gpsCard = inspected.nth(0);
  const factText = async (card, label) => card.locator('.fact', { has: page.locator(`dt:text-is("${label}")`) }).locator('.fact-value').first().innerText();
  assert.match(await gpsCard.locator('.headline').innerText(), /Reveals where, when and with which phone/);
  assert.match(await factText(gpsCard, 'Near'), /( of |^In )/);
  assert.match(await gpsCard.locator('.fact', { has: page.locator('dt:text-is("Near")') }).locator('.fact-note').first().innerText(), /France$/);
  assert.equal(await factText(gpsCard, 'Phone'), 'Apple iPhone 15 Pro');
  assert.equal(await factText(gpsCard, 'Light outside'), 'Dark: it was night');
  const maps = gpsCard.locator('a.chip', { hasText: 'Open in Apple Maps' });
  assert.match(await maps.getAttribute('href'), /^https:\/\/maps\.apple\.com\/\?ll=48\.858092,2\.294500&/);
  assert.equal(await maps.getAttribute('target'), '_blank');
  assert.match(await inspected.nth(1).locator('.headline').innerText(), /no hidden details/);
  assert.match(await inspected.nth(2).innerText(), /PNG/);
  console.log('  ✓ Inspect: place, phone, daylight and Apple Maps link');

  // All details fold-out and Copy everything
  const details = gpsCard.locator('details.all-details');
  assert.equal(await details.getAttribute('open'), null, 'All details starts closed');
  const count = Number(await details.locator('summary .count').innerText());
  await details.locator('summary').click();
  assert.equal(await details.locator('.raw-row').count(), count);
  assert.ok(count > 20, `only ${count} details`);
  await details.getByRole('button', { name: 'Copy everything' }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.all-details .chip')].some((b) => /Copied/.test(b.textContent)));
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(copied, /^gps\.jpg/);
  assert.match(copied, /SN-0042-TEST/);
  console.log(`  ✓ Inspect: All details (${count}) and Copy everything`);

  // Selectable values, but no long-press selection elsewhere
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).userSelect), 'none');
  assert.equal(await gpsCard.locator('.fact-value').first().evaluate((el) => getComputedStyle(el).userSelect), 'text');
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).touchAction), 'manipulation');

  // Make a clean copy → back to Clean mode with one more card
  const before = await page.locator('#results .card').count();
  await gpsCard.getByRole('button', { name: 'Make a clean copy' }).click();
  assert.equal(await page.getAttribute('body', 'data-mode'), 'clean');
  await page.waitForFunction((n) => document.querySelectorAll('#results .card.is-done').length === n, before + 1, { timeout: 30000 });
  console.log('  ✓ Inspect → Make a clean copy');

  // The mode is remembered
  await page.click('#mode-inspect');
  await page.reload();
  assert.equal(await page.getAttribute('body', 'data-mode'), 'inspect');
  await page.click('#mode-clean');
  console.log('  ✓ mode remembered after reload');

  // ---------- Hidden pictures ----------
  await page.click('#mode-inspect');
  await page.setInputFiles('#file-input', ['cropped.jpg', 'edited.jpg', 'motion.jpg', 'portrait.jpg'].map((n) => path.join(fixtures, n)));
  await page.waitForFunction(() => document.querySelectorAll('.inspect-card.is-done').length === 4, null, { timeout: 30000 });
  const hp = page.locator('.inspect-card');
  const tileTexts = (i) => hp.nth(i).locator('.hp-tile').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ')));
  const cropTiles = await tileTexts(0);
  assert.equal(cropTiles.length, 2);
  assert.match(cropTiles[0], /^Hidden preview Shows the photo before it was cropped 160 × 120 px/);
  assert.match(await hp.nth(0).locator('.headline').innerText(), /before it was cropped/);
  assert.match((await tileTexts(1))[0], /Different from the photo: it was edited/);
  assert.match((await tileTexts(1))[0], /160 × 120 px/, 'sideways preview is turned upright');
  const motionTiles = await tileTexts(2);
  assert.match(motionTiles[0], /^Motion photo video 1 s video/);
  assert.match(motionTiles[1], /^HDR brightness map/);
  assert.match(await hp.nth(2).locator('.headline').innerText(), /hides a video clip/);
  const portraitTiles = await tileTexts(3);
  assert.deepEqual(portraitTiles.map((t) => t.split(/ (Matches|\d)/)[0]), ['Editing app preview', 'Original before the blur', 'Depth map']);
  assert.match(portraitTiles[0], /Matches the photo/);
  // every hidden picture actually shows
  const broken = await page.$$eval('.hp-media img', (imgs) => imgs.filter((i) => !i.complete || !i.naturalWidth).length);
  assert.equal(broken, 0);
  console.log('  ✓ hidden pictures: uncropped preview, edited preview, video, HDR map, portrait original and depth');

  // Viewer: side by side for the uncropped preview, a playing video for the motion photo
  await hp.nth(0).locator('.hp-tile').first().click();
  assert.ok(await page.locator('#viewer-sheet').isVisible());
  assert.deepEqual(await page.locator('#viewer-body figcaption').allInnerTexts(), ['Hidden inside', 'The photo']);
  await page.keyboard.press('Escape');
  assert.ok(!(await page.locator('#viewer-sheet').isVisible()));
  await hp.nth(2).locator('.hp-tile').first().click();
  const video = page.locator('#viewer-body video');
  assert.match(await video.getAttribute('src'), /^blob:/);
  if (await page.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'))) {
    await page.waitForFunction(() => { const v = document.querySelector('#viewer-body video'); return v && v.readyState >= 2 && v.videoWidth === 64; }, null, { timeout: 10000 });
    console.log('  ✓ viewer: side-by-side comparison, motion-photo video plays');
  } else {
    console.log('  ✓ viewer: side-by-side comparison (this browser has no H.264, video playback not checked)');
  }
  await page.locator('#viewer-body [data-close]').click();
  await page.waitForFunction(() => !document.getElementById('viewer-sheet').open && !document.getElementById('viewer-body').childElementCount);

  // A clean copy of the motion photo keeps none of it
  await hp.nth(2).getByRole('button', { name: 'Make a clean copy' }).click();
  const motionCard = page.locator('#results .card').last();
  await motionCard.locator('a.download').waitFor({ timeout: 30000 });
  const [motionDl] = await Promise.all([page.waitForEvent('download'), motionCard.locator('a.download').click()]);
  const motionClean = new Uint8Array(fs.readFileSync(await motionDl.path()));
  assert.deepEqual(Extras.extract(motionClean), []);
  assert.ok(!Buffer.from(motionClean).includes('ftyp'), 'no video left');
  console.log('  ✓ clean copy of a motion photo has no video or extra pictures');

  const external = requests.filter((u) => !u.startsWith(origin) && !u.startsWith('blob:') && !u.startsWith('data:'));
  assert.deepEqual(external, [], 'page made outside requests');
  console.log(`  ✓ no outside network requests (${requests.length} local)`);
  assert.deepEqual(errors, []);
  console.log('  ✓ no console errors');

  // ---------- Check for updates: newer, same, offline ----------
  {
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    const p = await ctx.newPage();
    const VERSION = JSON.parse(fs.readFileSync(path.join(root, 'version.json'), 'utf8')).version;
    let reply = null;
    await p.route('**/version.json', (route) => (reply ? route.fulfill({ json: reply }) : route.abort('internetdisconnected')));
    await p.goto(origin + '/');
    assert.equal(await p.locator('#about-version').textContent(), String(VERSION));
    await p.click('#open-about');

    reply = { version: VERSION + 1, notes: 'Something new.' };
    await p.click('#check-updates');
    await p.waitForSelector('#update-status.is-new');
    assert.match(await p.locator('#update-status').innerText(), new RegExp(`Version ${VERSION + 1} is available\\.\\s+Something new\\.`));
    assert.ok(await p.locator('#apply-update').isVisible());

    reply = { version: VERSION, notes: '' };
    await p.click('#check-updates');
    await p.waitForSelector('#update-status.is-ok');
    assert.match(await p.locator('#update-status').innerText(), /latest version/);

    reply = null;
    await p.click('#check-updates');
    await p.waitForSelector('#update-status.is-offline');
    assert.match(await p.locator('#update-status').innerText(), /offline/);
    await ctx.close();
    console.log('  ✓ Check for updates: newer, same and offline');
  }

  // ---------- Install button: shown in a tab, iPhone steps, hidden from the home screen ----------
  {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    const ctx = await browser.newContext({ serviceWorkers: 'block', userAgent: iphone, viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage();
    await p.goto(origin + '/');
    assert.ok(await p.locator('#install').isVisible(), 'Install button visible in a browser tab');
    await p.click('#install');
    assert.ok(await p.locator('#install-sheet').isVisible());
    assert.ok(await p.locator('#install-ios').isVisible());
    assert.match(await p.locator('#install-ios').innerText(), /Add to Home Screen/);
    await ctx.close();

    const ctx2 = await browser.newContext({ serviceWorkers: 'block' });
    await ctx2.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : real(q));
    });
    const p2 = await ctx2.newPage();
    await p2.goto(origin + '/');
    assert.ok(!(await p2.locator('#install').isVisible()), 'Install button hidden when opened from the home screen');
    await ctx2.close();
    console.log('  ✓ Install button: shown in a tab, hidden from the home screen');
  }

  // ---------- Offline: works with no connection once opened ----------
  {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto(origin + '/');
    await p.evaluate(() => navigator.serviceWorker.ready);
    await p.waitForFunction(async () => (await caches.keys()).filter((k) => k.startsWith('stripper-')).length === 2);
    await p.reload(); // now controlled by the service worker
    await ctx.setOffline(true);
    await p.reload();
    await p.click('#mode-inspect');
    await p.setInputFiles('#file-input', [path.join(fixtures, 'gps.jpg')]);
    await p.waitForFunction(() => document.querySelector('.inspect-card.is-done') && !document.querySelector('.is-pending'), null, { timeout: 30000 });
    assert.match(await p.locator('.inspect-card').innerText(), /France/);
    await p.click('#mode-clean');
    await p.setInputFiles('#file-input', [path.join(fixtures, 'gps.jpg')]);
    await p.waitForSelector('#results .card.is-done');
    assert.deepEqual(errs, []);
    await ctx.close();
    console.log('  ✓ works offline (Clean, Inspect and the town list)');
  }

  if (process.env.SCREENSHOT_DIR) {
    await page.selectOption('#opt-format', 'auto');
    await page.locator('details.options summary').click();
    await page.waitForTimeout(800);
    for (const scheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, `screenshot-${scheme}.png`), fullPage: true });
    }
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const p = await phone.newPage();
    await p.goto(origin + '/');
    await p.click('#mode-inspect');
    await p.setInputFiles('#file-input', [path.join(fixtures, 'gps.jpg')]);
    await p.waitForFunction(() => document.querySelector('.inspect-card.is-done') && !document.querySelector('.is-pending'));
    for (const scheme of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: scheme });
      await p.screenshot({ path: path.join(process.env.SCREENSHOT_DIR, `inspect-${scheme}.png`), fullPage: true });
    }
    await phone.close();
  }
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? '\nE2E FAILED' : '\nE2E passed');
process.exit(failed ? 1 : 0);
