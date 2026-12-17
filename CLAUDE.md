# Stripper: notes for Claude

Personal web app; the owner uses it on an iPhone. Write to him in short plain words, ask tap questions, give links for facts.

## Brief

Remove hidden data from photos before sharing them (GPS above all), and give each copy a new checksum. Second mode: show what a photo gives away.

- **Clean** (original request): decode → canvas → nudge a random ≤32×32 patch by ±1/255 → encode → `sanitize()` → re-scan to verify. Random file names, zip of all, Save / Share… on phones.
- **Inspect** (version 2): hidden data only, no reading of the picture itself (no OCR, no AI). Separate mode next to Clean (`body[data-mode]`, remembered in `stripper:mode`). Plain-language sections (Where, When, Device, How it was taken, History & origin, People & notes, File) plus an "All details (N)" fold-out, closed by default, with readable tag names and "Copy everything". "Make a clean copy" sends the photo to Clean.
- **Hidden pictures** (version 3, asked for: "view hidden preview thumbnail, other images (like the live thing), the image without cropping"): a gallery at the top of each Inspect card (`js/extras.js` finds them, `js/inspect-view.js` shows them). Previews are turned like the photo and compared with it: "Shows the photo before it was cropped" (different shape), "Different from the photo: it was edited…" (different content), or "Matches the photo". Tap opens a viewer sheet (side by side with the photo when they differ; videos play). No Save button: viewing only. iPhone Live Photo videos are separate files that never reach a web page; Android motion photos carry theirs inside. HEIC extras are not extracted (browsers can't show them on their own).
- **Location:** no map tiles. The nearest town comes from the offline GeoNames list in `data/places.js`. The only outside link is **Open in Apple Maps** (`maps.apple.com/?ll=…`), opened only when he taps it, with a note that it sends the position to Apple. He chose this over a street map and over online reverse geocoding. Do **not** add OpenStreetMap Nominatim: its usage policy forbids AI tools from suggesting or building it in unless the owner chooses it himself.

## House rules (apply without asking)

- Light and dark follow the phone. Plain HTML/CSS/JS, no build step, system fonts.
- No tracking, analytics, ads, accounts, cookies or outside servers. The CSP allows only the app's own files (`connect-src 'self'` is for `version.json`).
- Works offline: `sw.js` precaches the app and keeps `data/places.js` in its own cache (`stripper-places-v1`; bump it when the town list changes).
- No zoom: viewport `maximum-scale=1, user-scalable=no`, `touch-action: manipulation`, gesture/two-finger touchmove cancelled in `js/shell.js`.
- No text selection on long press (`user-select: none`, `-webkit-touch-callout: none`). Values worth copying have `.selectable` and a Copy button.
- Install button (hidden when running from the home screen) with iOS 26 steps; Check for updates in the ⓘ About sheet.
- Storage and cache names start with `stripper`. Safe areas, 16px inputs, 44px touch targets, reduced motion.
- Public repo: no personal data or secrets in code, fixtures or commit messages. Test images use fake data (Eiffel Tower GPS).

## Every change

1. Bump the version (a whole number) in **three places**: `VERSION` and `NOTES` in `js/shell.js`, `VERSION` in `sw.js`, and `version.json` (`version` and a one-line `notes`).
2. Add any new app file to `APP_FILES` in `sw.js`.
3. `npm test` and `npm run test:e2e` (Playwright is preinstalled in Claude's cloud sessions; the test also checks updates, Install and offline).

## Publishing

GitHub Pages serves branch `claude/exciting-pascal-1i2dni` (the default branch) at https://hichamabd.github.io/Stripper/. Push straight to it. Check it's live: `gh api repos/hichamAbd/Stripper --jq .has_pages` and the latest "pages build and deployment" run in `gh api repos/hichamAbd/Stripper/actions/runs`. It is listed on his Shelf (https://hichamabd.github.io/Shelf/, repo `hichamAbd/Shelf`): update the entry there if the app's name or purpose changes.

## Town list

`python3 scripts/make-places.py DIR` builds `data/places.js` from `cities1000.zip`, `admin1CodesASCII.txt` and `countryInfo.txt` downloaded from https://download.geonames.org/export/dump/ (CC BY 4.0, credited in the About sheet). About 172,000 places, 2.4 MB compressed. Download into a fresh folder and run Python with `-I`.
