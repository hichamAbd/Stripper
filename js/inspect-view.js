/*!
 * Stripper — inspect-view.js
 *
 * Inspect mode: shows everything a photo gives away, in plain language, plus
 * every raw detail. Nothing is changed and nothing is sent anywhere. The only
 * outside link is "Open in Apple Maps", which the person has to tap.
 */
(function () {
  'use strict';

  var Meta = window.StripperMeta;
  var Extras = window.StripperExtras;
  var Inspect = window.StripperInspect;
  var Places = window.StripperPlaces;
  var D = window.StripperDOM;
  var h = D.h;

  var list = document.getElementById('inspect-results');
  var clearBar = document.getElementById('inspect-bulk');
  var viewer = document.getElementById('viewer-sheet');
  var viewerBody = document.getElementById('viewer-body');
  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var items = [];

  function add(files) {
    files.forEach(function (file) {
      var it = { file: file, url: null, decoded: null, alive: true };
      it.card = h('article', { class: 'card inspect-card is-working' });
      it.card.append(h('div', { class: 'inspect-loading' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Reading ' + (file.name || 'photo') + '…'));
      items.push(it);
      list.append(it.card);
      run(it);
    });
    clearBar.hidden = !items.length;
  }

  function remove(it) {
    it.alive = false;
    if (it.url) URL.revokeObjectURL(it.url);
    (it.urls || []).forEach(function (u) { URL.revokeObjectURL(u); });
    it.card.remove();
    items.splice(items.indexOf(it), 1);
    clearBar.hidden = !items.length;
  }

  function clearAll() { items.slice().forEach(remove); }

  /** Decode the photo for the preview (and its real size). HEIC fails outside Safari: that's fine. */
  function decode(it) {
    it.url = URL.createObjectURL(it.file);
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { it.img = img; it.decoded = { width: img.naturalWidth, height: img.naturalHeight }; resolve(true); };
      img.onerror = function () { resolve(false); };
      img.src = it.url;
    });
  }

  // ---------------------------------------------------------------------------
  // Hidden pictures: previews, depth and HDR maps, portrait originals, video
  // ---------------------------------------------------------------------------

  function loadImage(url) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = url;
    });
  }

  function orientationOf(report) {
    var t = report.raw && report.raw.tiff[0];
    var o = t && t.ifd0.get(0x0112);
    return o && Array.isArray(o.value) && o.value[0] >= 1 && o.value[0] <= 8 ? o.value[0] : 1;
  }

  /** Turn a picture the way the photo's rotation flag says (hidden previews have no flag of their own). */
  function orient(img, o) {
    var w = img.naturalWidth, h = img.naturalHeight, c = document.createElement('canvas');
    c.width = o >= 5 ? h : w;
    c.height = o >= 5 ? w : h;
    var ctx = c.getContext('2d');
    var m = { 2: [-1, 0, 0, 1, w, 0], 3: [-1, 0, 0, -1, w, h], 4: [1, 0, 0, -1, 0, h], 5: [0, 1, 1, 0, 0, 0],
      6: [0, 1, -1, 0, h, 0], 7: [0, -1, -1, 0, h, w], 8: [0, -1, 1, 0, 0, w] }[o];
    if (m) ctx.transform.apply(ctx, m);
    ctx.drawImage(img, 0, 0);
    return c;
  }

  function sizeOf(src) { return { w: src.naturalWidth || src.width, h: src.naturalHeight || src.height }; }

  function shrink(src, max) {
    var s = sizeOf(src), k = Math.min(1, max / Math.max(s.w, s.h));
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(s.w * k));
    c.height = Math.max(1, Math.round(s.h * k));
    var ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }

  /** Small previews are often padded with black bars; find the picture inside them. */
  function trimBars(c) {
    var w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data;
    function lum(x, y) { var i = (y * w + x) * 4; return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; }
    function darkRow(y) { for (var x = 0; x < w; x++) if (lum(x, y) > 24) return false; return true; }
    function darkCol(x, t, b) { for (var y = t; y < b; y++) if (lum(x, y) > 24) return false; return true; }
    var top = 0, bottom = h, left = 0, right = w;
    while (top < h * 0.4 && darkRow(top)) top++;
    while (bottom > h * 0.6 && darkRow(bottom - 1)) bottom--;
    while (left < w * 0.4 && darkCol(left, top, bottom)) left++;
    while (right > w * 0.6 && darkCol(right - 1, top, bottom)) right--;
    return { x: left, y: top, w: right - left, h: bottom - top };
  }

  function grid(c, box, n) {
    var g = document.createElement('canvas');
    g.width = g.height = n;
    var ctx = g.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(c, box.x, box.y, box.w, box.h, 0, 0, n, n);
    var d = ctx.getImageData(0, 0, n, n).data, out = new Float32Array(n * n);
    for (var i = 0; i < n * n; i++) out[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    return out;
  }

  /** Does a hidden preview show the same picture as the photo? */
  function compare(preview, photo) {
    var a = shrink(preview, 256), b = shrink(photo, 256);
    var box = trimBars(a), whole = { x: 0, y: 0, w: b.width, h: b.height };
    if (box.w < 4 || box.h < 4) return null;
    if (Math.abs((box.w / box.h) / (whole.w / whole.h) - 1) > 0.04) {
      return { tone: 'danger', text: 'Shows the photo before it was cropped' };
    }
    var N = 32, B = 4, g1 = grid(a, box, N), g2 = grid(b, whole, N), total = 0, worst = 0;
    for (var by = 0; by < N; by += B) {
      for (var bx = 0; bx < N; bx += B) {
        var sum = 0;
        for (var y = by; y < by + B; y++) for (var x = bx; x < bx + B; x++) sum += Math.abs(g1[y * N + x] - g2[y * N + x]);
        total += sum;
        worst = Math.max(worst, sum / (B * B));
      }
    }
    if (worst > 28 || total / (N * N) > 16) return { tone: 'warn', text: 'Different from the photo: it was edited after this preview was made' };
    return { tone: 'ok', text: 'Matches the photo' };
  }

  function track(it, url) { (it.urls = it.urls || []).push(url); return url; }

  function prepareExtras(it, bytes) {
    var o = orientationOf(it.report);
    it.extras = Extras.extract(bytes);
    return Promise.all(it.extras.map(function (x) {
      x.url = track(it, URL.createObjectURL(new Blob([x.bytes], { type: x.mime })));
      x.bytes = null;
      x.isVideo = x.mime.indexOf('video/') === 0;
      x.display = x.url;
      if (x.isVideo) return null;
      return loadImage(x.url).then(function (img) {
        if (!img) { x.broken = true; return null; }
        var turn = o > 1 && !x.ownOrientation;
        var shown = turn ? orient(img, o) : img;
        var size = sizeOf(shown);
        x.width = size.w;
        x.height = size.h;
        if (x.compare && it.img) {
          try { x.verdict = compare(shown, it.img); } catch (e) { /* canvas unavailable: no verdict */ }
        }
        if (!turn) return null;
        return new Promise(function (resolve) {
          shown.toBlob(function (blob) {
            if (blob) x.display = track(it, URL.createObjectURL(blob));
            resolve();
          }, 'image/png');
        });
      });
    })).catch(function () { /* show what we have */ });
  }

  var SOURCES = {
    EXIF: 'found in the EXIF data', JFXX: 'found in the JFIF header', Photoshop: 'found in the Photoshop data',
    XMP: 'found in the XMP data', 'Extended XMP': 'found in the extended XMP data',
    'Multi-picture index': 'found after the end of the photo (multi-picture index)', 'After the photo': 'found after the end of the photo'
  };

  function seconds(n) { return (n < 10 ? Math.round(n * 10) / 10 : Math.round(n)) + ' s'; }

  function infoLine(x) {
    var parts = [];
    if (x.isVideo) { if (x.duration) parts.push(seconds(x.duration) + ' video'); }
    else if (x.width && x.height) parts.push(x.width + ' × ' + x.height + ' px');
    parts.push(Meta.formatBytes(x.size));
    return parts.join(' · ');
  }

  function media(x, big) {
    if (x.isVideo) {
      var v = h('video', { src: x.url, muted: true, loop: true, playsinline: true, preload: 'metadata' });
      v.muted = true;
      if (big) { v.controls = true; v.autoplay = true; }
      else if (!reduceMotion) v.autoplay = true;
      return v;
    }
    if (x.broken) return h('span', { class: 'hp-broken', text: /heic|avif/.test(x.mime) ? 'Can’t be shown in this browser' : 'Can’t be shown' });
    return h('img', { src: x.display, alt: x.label });
  }

  function tile(it, x) {
    return h('button', { type: 'button', class: 'hp-tile', onclick: function () { openViewer(it, x); } },
      h('span', { class: 'hp-media' }, media(x, false), x.isVideo ? D.icon(D.ICONS.play, 'hp-play') : null),
      h('span', { class: 'hp-label', text: x.label }),
      x.verdict ? h('span', { class: 'hp-verdict tone-' + x.verdict.tone, text: x.verdict.text }) : null,
      h('span', { class: 'hp-info', text: infoLine(x) }));
  }

  function picturesGroup(it) {
    if (!it.extras || !it.extras.length) return null;
    return h('section', { class: 'facts-group pictures-group' },
      h('h4', null, D.icon(D.ICONS.pictures), 'Hidden pictures'),
      h('div', { class: 'hp-grid' }, it.extras.map(function (x) { return tile(it, x); })));
  }

  function openViewer(it, x) {
    var parts = [h('div', { class: 'sheet-head' },
      h('h2', { text: x.label }),
      h('button', { type: 'button', class: 'icon-btn', 'data-close': true, 'aria-label': 'Close' }, '×'))];
    if (x.verdict && x.verdict.tone !== 'ok' && it.previewOk) {
      parts.push(h('div', { class: 'viewer-compare' },
        h('figure', null, h('div', { class: 'viewer-frame' }, media(x, true)), h('figcaption', { text: 'Hidden inside' })),
        h('figure', null, h('div', { class: 'viewer-frame' }, h('img', { src: it.url, alt: 'The photo' })), h('figcaption', { text: 'The photo' }))));
    } else {
      parts.push(h('div', { class: 'viewer-frame viewer-media' }, media(x, true)));
    }
    if (x.verdict) parts.push(h('p', { class: 'hp-verdict tone-' + x.verdict.tone, text: x.verdict.text }));
    parts.push(h('p', { class: 'viewer-note', text: x.note }));
    parts.push(h('p', { class: 'small muted', text: infoLine(x) + ' · ' + (SOURCES[x.source] || x.source) }));
    viewerBody.replaceChildren.apply(viewerBody, parts);
    window.StripperShell.openSheet(viewer);
  }

  viewer.addEventListener('close', function () { viewerBody.replaceChildren(); });

  function picturesSummary(it) {
    var x = it.extras || [];
    var tone = function (t) { return x.some(function (e) { return e.verdict && e.verdict.tone === t; }); };
    return { cropped: tone('danger'), edited: tone('warn'), video: x.some(function (e) { return e.isVideo; }) };
  }

  function picturesText(it) {
    if (!it.extras || !it.extras.length) return '';
    return '\n\nHIDDEN PICTURES\n' + it.extras.map(function (x) {
      return '  ' + x.label + ': ' + infoLine(x) + (x.verdict ? ' (' + x.verdict.text + ')' : '');
    }).join('\n');
  }

  // ---------------------------------------------------------------------------

  function run(it) {
    Promise.all([D.readBytes(it.file), decode(it)]).then(function (res) {
      if (!it.alive) return null;
      it.report = Meta.scan(res[0]);
      it.previewOk = res[1];
      return prepareExtras(it, res[0]).then(function () { return it.report; });
    }).then(function (report) {
      if (!report || !it.alive) return;
      var needsPlaces = report.gps && !Places.isLoaded();
      render(it, needsPlaces);
      if (needsPlaces) {
        Places.load().then(function () { if (it.alive) render(it, false); }, function () {
          if (it.alive) { it.placesFailed = true; render(it, false); }
        });
      }
    }).catch(function () {
      if (!it.alive) return;
      it.card.className = 'card inspect-card is-error';
      it.card.replaceChildren(h('p', { class: 'verdict is-error' }, 'This file couldn’t be read.'));
    });
  }

  function factRow(f, it) {
    var value = h('span', { class: 'fact-value selectable', text: f.value });
    var extras = [];
    if (f.note) extras.push(h('span', { class: 'fact-note selectable', text: f.note }));
    var actions = [];
    if (f.copy) actions.push(D.copyButton(f.copy));
    if (f.action && f.action.type === 'maps') {
      actions.push(h('a', {
        class: 'chip', href: D.appleMapsUrl(f.action.lat, f.action.lon), target: '_blank', rel: 'noopener noreferrer'
      }, D.icon(D.ICONS.external), h('span', { text: 'Open in Apple Maps' })));
    }
    var dd = h('dd', null, value, extras, actions.length ? h('span', { class: 'fact-actions' }, actions) : null);
    if (f.action && f.action.type === 'maps') dd.append(h('span', { class: 'fact-note', text: 'Opening Maps sends this location to Apple.' }));
    if (f.pending) dd.className = 'is-pending';
    return h('div', { class: 'fact' + (f.tone ? ' tone-' + f.tone : '') }, h('dt', { text: f.label }), dd);
  }

  function render(it, placesPending) {
    var report = it.report;
    var result = Inspect.analyze(report, {
      fileName: it.file.name,
      fileSize: it.file.size,
      decoded: it.decoded,
      pictures: picturesSummary(it),
      places: Places,
      placesPending: placesPending
    });
    if (it.placesFailed && report.gps) {
      result.sections[0].facts.unshift({ label: 'Near', value: 'Town list not available', note: 'open Stripper once while online to download it' });
    }

    var thumb = it.previewOk
      ? h('img', { src: it.url, alt: '' })
      : h('div', { class: 'thumb-empty', text: (report.format || '').toUpperCase() });
    var head = h('div', { class: 'inspect-head' },
      h('div', { class: 'thumb' }, thumb),
      h('div', { class: 'inspect-title' },
        h('h3', { class: 'name', text: it.file.name || 'Pasted image', title: it.file.name || '' }),
        h('p', { class: 'headline tone-' + result.headline.tone, text: result.headline.text })),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove', title: 'Remove', onclick: function () { remove(it); } }, '×'));

    var sections = result.sections.map(function (s) {
      return h('section', { class: 'facts-group' },
        h('h4', null, D.icon(D.ICONS[s.id] || D.ICONS.file), s.title),
        h('dl', { class: 'fact-list' }, s.facts.map(function (f) { return factRow(f, it); })));
    });

    var details = h('details', { class: 'all-details' },
      h('summary', null, 'All details', h('span', { class: 'count', text: String(result.rawCount) })),
      h('div', { class: 'all-details-body' },
        h('div', { class: 'all-details-tools' }, D.copyButton(function () {
          return Inspect.toText(result, it.file.name || 'Photo') + picturesText(it);
        }, 'Copy everything')),
        result.raw.map(function (gr) {
          return h('div', { class: 'raw-group' },
            h('h5', { text: gr.group }),
            h('dl', { class: 'raw-rows' }, gr.rows.map(function (r) {
              return h('div', { class: 'raw-row' }, h('dt', { class: 'selectable', text: r.name }), h('dd', { class: 'selectable', text: r.value }));
            })));
        })));

    var actions = h('div', { class: 'actions' },
      h('button', {
        type: 'button', class: 'btn primary', onclick: function () { window.Stripper.cleanFiles([it.file]); }
      }, 'Make a clean copy'));

    it.card.className = 'card inspect-card is-done';
    it.card.replaceChildren(head, h('div', { class: 'facts-groups' }, picturesGroup(it), sections), details, actions);
  }

  document.getElementById('inspect-clear').addEventListener('click', clearAll);

  window.StripperInspectView = { add: add, clearAll: clearAll, count: function () { return items.length; } };
})();
