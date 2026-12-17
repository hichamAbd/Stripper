/*!
 * Stripper — dom.js
 *
 * Tiny DOM helpers shared by the views. Text always goes in through
 * textContent, never innerHTML, because metadata strings come from the photo
 * file and must never be treated as HTML.
 */
(function (root) {
  'use strict';

  function append(el, kid) {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) { kid.forEach(function (k) { append(el, k); }); return; }
    el.append(kid instanceof Node ? kid : String(kid));
  }

  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v == null || v === false) return;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';

  /** Line icon from a list of SVG path strings (24×24 grid, stroked). */
  function icon(paths, cls) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'icon' + (cls ? ' ' + cls : ''));
    paths.forEach(function (d) {
      var el;
      if (d.charAt(0) === 'c') { // "c cx cy r" → circle
        var p = d.split(' ');
        el = document.createElementNS(SVG_NS, 'circle');
        el.setAttribute('cx', p[1]); el.setAttribute('cy', p[2]); el.setAttribute('r', p[3]);
      } else {
        el = document.createElementNS(SVG_NS, 'path');
        el.setAttribute('d', d);
      }
      svg.appendChild(el);
    });
    return svg;
  }

  var ICONS = {
    where: ['M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z', 'c 12 9.5 2.5'],
    when: ['c 12 12 8.5', 'M12 7.5V12l3 2'],
    device: ['M9 2.5h6a2.5 2.5 0 0 1 2.5 2.5v14a2.5 2.5 0 0 1-2.5 2.5H9A2.5 2.5 0 0 1 6.5 19V5A2.5 2.5 0 0 1 9 2.5z', 'M10.5 18.5h3'],
    shot: ['M4 8.5A2.5 2.5 0 0 1 6.5 6h1.8l1.4-2h4.6l1.4 2h1.8A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z', 'c 12 13 3.5'],
    history: ['M4 20h4L19 9l-4-4L4 16z', 'm13.5 6.5 4 4'],
    people: ['c 12 8 3.5', 'M5 20.5c.8-3.8 3.6-6 7-6s6.2 2.2 7 6'],
    file: ['M6.5 2.5h7l4 4v13a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2z', 'M13.5 2.5v4h4'],
    copy: ['M9 9h9.5a1.5 1.5 0 0 1 1.5 1.5V20a1.5 1.5 0 0 1-1.5 1.5H9A1.5 1.5 0 0 1 7.5 20v-9.5A1.5 1.5 0 0 1 9 9z', 'M16.5 9V5.5A1.5 1.5 0 0 0 15 4H5.5A1.5 1.5 0 0 0 4 5.5V15a1.5 1.5 0 0 0 1.5 1.5H7.5'],
    pictures: ['M5.5 8h9A2 2 0 0 1 16.5 10v8.5a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z', 'M7.5 4.5h11a2 2 0 0 1 2 2v10',
      'm3.5 17 3.6-3.2 2.9 2.4 2-1.6 4.5 3.9'],
    play: ['M8.5 5.8v12.4a.8.8 0 0 0 1.2.7l9.9-6.2a.8.8 0 0 0 0-1.4L9.7 5.1a.8.8 0 0 0-1.2.7z'],
    external: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10']
  };

  /** Copy text to the clipboard; resolves true on success. */
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallback(); });
    }
    return Promise.resolve(fallback());
    function fallback() {
      var ta = h('textarea', { class: 'offscreen', readonly: true });
      ta.value = text;
      document.body.append(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { /* not allowed */ }
      ta.remove();
      return ok;
    }
  }

  /** A small "Copy" button that says "Copied" for a moment. */
  function copyButton(getText, label) {
    label = label || 'Copy';
    var btn = h('button', { type: 'button', class: 'chip' }, icon(ICONS.copy), h('span', { text: label }));
    btn.addEventListener('click', function () {
      copyText(typeof getText === 'function' ? getText() : getText).then(function (ok) {
        btn.lastChild.textContent = ok ? 'Copied' : 'Couldn’t copy';
        btn.classList.toggle('is-done', ok);
        setTimeout(function () { btn.lastChild.textContent = label; btn.classList.remove('is-done'); }, 1600);
      });
    });
    return btn;
  }

  function readBytes(blob) {
    if (blob.arrayBuffer) return blob.arrayBuffer().then(function (b) { return new Uint8Array(b); });
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(new Uint8Array(fr.result)); };
      fr.onerror = function () { reject(fr.error); };
      fr.readAsArrayBuffer(blob);
    });
  }

  /** Apple Maps link: opens the Maps app on iPhone, Apple Maps on the web elsewhere. */
  function appleMapsUrl(lat, lon) {
    return 'https://maps.apple.com/?ll=' + lat.toFixed(6) + ',' + lon.toFixed(6) + '&q=' + encodeURIComponent('Photo location');
  }

  root.StripperDOM = {
    h: h, append: append, icon: icon, ICONS: ICONS, copyText: copyText, copyButton: copyButton,
    readBytes: readBytes, appleMapsUrl: appleMapsUrl
  };
})(window);
