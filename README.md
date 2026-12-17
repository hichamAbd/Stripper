# Stripper

**Share the photo, not your location.**

Live: **https://hichamabd.github.io/Stripper/**

Stripper is a small web app with two modes:

- **Clean** removes every piece of hidden data from your photos before you post them: GPS coordinates, date and time, phone model, serial numbers, editing history, embedded thumbnails, motion-photo video, all of it. Every cleaned copy also gets a brand-new checksum, so the file you post can't be matched byte-for-byte to your original.
- **Inspect** shows what a photo gives away, in plain words, without changing it: the nearest town, when it was taken and whether it was dark, which phone and which lens (a selfie?), the camera settings, edits, "made with AI" labels, Facebook tracking codes, signs of cropping, and every raw detail in an "All details" fold-out.
- **Hidden pictures** (in Inspect): the small preview saved inside the photo, compared with the photo itself, so you can see when it still shows the picture **before it was cropped or edited**; bigger previews; the video of an Android motion photo; the sharp original kept by portrait modes; depth and HDR brightness maps. Tap one to see it large. (An iPhone Live Photo keeps its video in a separate file, which the photo picker doesn't hand to websites, so only the still is seen. Android motion photos carry the video inside the file: [format](https://developer.android.com/media/platform/motion-photo-format).)

It runs **entirely in your browser**. Photos are never uploaded: the page's Content-Security-Policy only lets it load its own files, it uses no third-party code, fonts or analytics, and it keeps working in airplane mode. The one exception is **Open in Apple Maps** in Inspect mode, which sends the photo's position to Apple, and only when you tap it.

## Install on a phone

Open the link in Safari and tap **Install** at the top: it shows the steps (••• next to the address bar → Share → Add to Home Screen → keep *Open as Web App* on → Add). On Android, Install opens the browser's own prompt. Once opened, the app works offline.

**Updates:** tap the ⓘ button, then **Check for updates**. It only checks when you tap it.

## What it stores

Nothing about your photos. It remembers only which mode you last used (in the browser's storage, key `stripper:mode`) and your Clean options. The offline town list is kept in the browser's cache.

## How it works

| Step | What happens |
| --- | --- |
| **Read** | `js/metadata.js` reads EXIF (including GPS and maker notes), XMP, IPTC, JPEG comments, PNG text chunks, WebP metadata chunks, Content Credentials (C2PA), embedded thumbnails and data hidden after the end of the image. HEIC/AVIF files are searched for EXIF and XMP blocks. |
| **Hidden pictures** (Inspect) | `js/extras.js` pulls out the pictures stored inside the file: EXIF, JFXX, Photoshop and XMP previews, Google extended-XMP originals and depth maps, Multi-Picture Format images, and JPEGs or videos appended after the photo. The page turns each preview the way the photo is turned, then compares a 32×32 sample of both to say whether it matches, shows a different framing (cropped) or different content (edited). |
| **Explain** (Inspect) | `js/inspect.js` turns those tags into plain sentences. The nearest town comes from an offline list of 172,000 places (`data/places.js`, from [GeoNames](https://www.geonames.org/), CC BY 4.0), so the position never leaves the phone. Daylight is worked out from the sun's position at that time and place. |
| **Rebuild** (Clean) | Only the pixels are drawn onto a fresh canvas, the right way up, and a new file is encoded from them, so nothing from the original file is carried over. |
| **New fingerprint** | A random patch of up to 32×32 pixels is shifted by 1/255 in brightness. You can't see it, but every copy has a different checksum (SHA-256, MD5…). |
| **Verify** | Any block the browser's encoder may add is removed, then the result is scanned again. The card says "All removed" only if nothing identifying is left. |

The only thing left in a cleaned JPEG/WebP is a standard sRGB colour profile written by the browser, the same for everyone using that browser.

## What it can't do

- **The picture itself can still identify a place.** Street signs, the view from a window, reflections or landmarks. Crop before you post.
- **Reverse image search still works.** A new checksum defeats exact-file matching, but Google Lens and TinEye compare what the image *looks like*.
- **Camera sensor fingerprinting** (PRNU) can, with effort, link photos to the camera that took them. Re-encoding weakens it but can't promise to defeat it.
- **HEIC photos** only open in browsers that decode HEIC (Safari). On iPhone, the photo picker usually converts to JPEG anyway.
- Animated GIFs come out as a still PNG of the first frame.

## Development

Plain HTML, CSS and JavaScript with no build step. No dependencies for the app or the unit tests.

```sh
npm test            # unit tests (Node 20+)
npm run test:e2e    # real-browser test (needs Playwright)
python3 tests/fixtures/make_fixtures.py        # regenerate test images (needs Pillow and ffmpeg)
node scripts/make-icons.cjs                    # re-render icons/*.png (needs Playwright)
python3 scripts/make-places.py DOWNLOAD_DIR    # rebuild data/places.js from GeoNames files
```

The browser test cleans and inspects the fixtures, checks the downloads, the hidden pictures and their verdicts, the motion-photo video, the Apple Maps link, Check for updates (newer, same, offline), the Install button, offline use, and that no request leaves the page. The test images contain only fake data; their GPS position is the Eiffel Tower.

```
index.html            page and Content-Security-Policy
css/styles.css        styles (light and dark)
js/metadata.js        metadata scanner and sanitizer (pure functions)
js/inspect.js         Inspect: plain-language findings (pure functions)
js/extras.js          Inspect: hidden pictures and videos (pure functions)
js/places.js          offline nearest-town lookup
js/dom.js             small DOM helpers
js/shell.js           version, Check for updates, Install, no-zoom
js/inspect-view.js    Inspect screen
js/app.js             Clean screen and the re-encoding pipeline
js/zip.js             tiny zip writer for "Download all"
data/places.js        town list (generated, GeoNames CC BY 4.0)
sw.js                 service worker (offline)
version.json          latest version number, read by Check for updates
```
