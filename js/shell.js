/*!
 * Stripper — shell.js
 *
 * Everything around the main job: version number and "Check for updates",
 * the "Install" button (shown only in a browser tab), offline support through
 * the service worker, and no pinch/double-tap zoom.
 *
 * VERSION must match version.json and VERSION in sw.js. Bump all three
 * together on every change.
 */
(function () {
  'use strict';

  var VERSION = 3;
  var NOTES = 'Inspect now shows the pictures hidden inside a photo: the preview from before it was cropped or edited, motion-photo videos, depth and HDR maps.';

  var D = window.StripperDOM;
  var h = D.h;

  // ---------------------------------------------------------------------------
  // No zoom: the page behaves like an app. iPhone Safari ignores
  // user-scalable=no, so pinch is cancelled here as well.
  // ---------------------------------------------------------------------------

  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (type) {
    document.addEventListener(type, function (e) { e.preventDefault(); }, { passive: false });
  });
  document.addEventListener('touchmove', function (e) {
    if (e.touches && e.touches.length > 1) e.preventDefault();
  }, { passive: false });

  // ---------------------------------------------------------------------------
  // Service worker (offline support and updates)
  // ---------------------------------------------------------------------------

  var registration = null;
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').then(function (reg) { registration = reg; }).catch(function () { /* offline support unavailable */ });
  }

  // ---------------------------------------------------------------------------
  // Sheets (<dialog>)
  // ---------------------------------------------------------------------------

  function openSheet(dialog) {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  function closeSheet(dialog) {
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  }

  document.querySelectorAll('dialog.sheet').forEach(function (dialog) {
    dialog.addEventListener('click', function (e) {
      if (e.target === dialog || e.target.closest('[data-close]')) closeSheet(dialog);
    });
  });

  // ---------------------------------------------------------------------------
  // About + Check for updates
  // ---------------------------------------------------------------------------

  var about = document.getElementById('about-sheet');
  var updateStatus = document.getElementById('update-status');
  var checkBtn = document.getElementById('check-updates');

  document.getElementById('about-version').textContent = String(VERSION);
  document.getElementById('about-notes').textContent = NOTES;
  document.getElementById('open-about').addEventListener('click', function () {
    updateStatus.replaceChildren();
    openSheet(about);
  });

  function setStatus(tone) {
    updateStatus.className = 'update-status' + (tone ? ' is-' + tone : '');
    updateStatus.replaceChildren.apply(updateStatus, Array.prototype.slice.call(arguments, 1));
  }

  function applyUpdate() {
    setStatus('', 'Updating…');
    var reloaded = false;
    function reload() { if (!reloaded) { reloaded = true; location.reload(); } }
    if (!registration || !navigator.serviceWorker) { reload(); return; }
    navigator.serviceWorker.addEventListener('controllerchange', reload);
    registration.update().then(function () {
      var worker = registration.waiting || registration.installing;
      if (!worker) { reload(); return; }
      var go = function () { (registration.waiting || worker).postMessage({ type: 'SKIP_WAITING' }); };
      if (worker.state === 'installed') go();
      else worker.addEventListener('statechange', function () { if (worker.state === 'installed') go(); });
      setTimeout(reload, 15000); // safety net
    }).catch(reload);
  }

  function checkForUpdates() {
    checkBtn.disabled = true;
    setStatus('', 'Checking…');
    fetch('version.json', { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (latest) {
      if (latest.version > VERSION) {
        setStatus('new',
          h('strong', null, 'Version ' + latest.version + ' is available.'), ' ',
          h('span', { text: latest.notes || '' }),
          h('button', { type: 'button', class: 'btn primary', id: 'apply-update', onclick: applyUpdate }, 'Update'));
      } else {
        setStatus('ok', 'You have the latest version (' + VERSION + ').');
      }
    }).catch(function () {
      setStatus('offline', 'You’re offline, or the site can’t be reached. Try again later.');
    }).then(function () { checkBtn.disabled = false; });
  }
  checkBtn.addEventListener('click', checkForUpdates);

  // ---------------------------------------------------------------------------
  // Install (Add to Home Screen). Hidden when already running from the home screen.
  // ---------------------------------------------------------------------------

  var installBtn = document.getElementById('install');
  var installSheet = document.getElementById('install-sheet');
  var deferredPrompt = null;

  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  }
  var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  installBtn.hidden = isStandalone();
  document.documentElement.classList.toggle('is-standalone', isStandalone());

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
  });
  window.addEventListener('appinstalled', function () {
    deferredPrompt = null;
    installBtn.hidden = true;
  });

  installBtn.addEventListener('click', function () {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then(function () { deferredPrompt = null; });
      return;
    }
    document.getElementById('install-ios').hidden = !isIOS;
    document.getElementById('install-other').hidden = isIOS;
    openSheet(installSheet);
  });

  document.getElementById('copy-link').replaceWith(D.copyButton(function () { return location.href.split('#')[0]; }, 'Copy link'));

  window.StripperShell = { VERSION: VERSION, checkForUpdates: checkForUpdates, openSheet: openSheet, closeSheet: closeSheet };
})();
