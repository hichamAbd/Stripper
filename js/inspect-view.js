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
  var Inspect = window.StripperInspect;
  var Places = window.StripperPlaces;
  var D = window.StripperDOM;
  var h = D.h;

  var list = document.getElementById('inspect-results');
  var clearBar = document.getElementById('inspect-bulk');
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
      img.onload = function () { it.decoded = { width: img.naturalWidth, height: img.naturalHeight }; resolve(true); };
      img.onerror = function () { resolve(false); };
      img.src = it.url;
    });
  }

  function run(it) {
    Promise.all([D.readBytes(it.file), decode(it)]).then(function (res) {
      if (!it.alive) return;
      var report = Meta.scan(res[0]);
      it.report = report;
      it.previewOk = res[1];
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
          return Inspect.toText(result, it.file.name || 'Photo');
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
    it.card.replaceChildren(head, h('div', { class: 'facts-groups' }, sections), details, actions);
  }

  document.getElementById('inspect-clear').addEventListener('click', clearAll);

  window.StripperInspectView = { add: add, clearAll: clearAll, count: function () { return items.length; } };
})();
