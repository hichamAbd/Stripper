/*
 * Stripper — service worker: makes the app work offline.
 *
 * VERSION must match js/shell.js and version.json. Bump all three together.
 * version.json is never cached, so "Check for updates" always sees the truth.
 * The town list (data/places.js) lives in its own cache so it isn't
 * downloaded again with every app update; bump PLACES_CACHE when it changes.
 */
var VERSION = 3;
var APP_CACHE = 'stripper-app-v' + VERSION;
var PLACES_CACHE = 'stripper-places-v1';

var APP_FILES = [
  './',
  'index.html',
  'css/styles.css',
  'js/metadata.js',
  'js/extras.js',
  'js/zip.js',
  'js/places.js',
  'js/inspect.js',
  'js/dom.js',
  'js/shell.js',
  'js/inspect-view.js',
  'js/app.js',
  'favicon.svg',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png'
];
var PLACES_FILES = ['data/places.js'];

function fresh(url) { return new Request(url, { cache: 'reload' }); }

self.addEventListener('install', function (event) {
  event.waitUntil(Promise.all([
    caches.open(APP_CACHE).then(function (cache) { return cache.addAll(APP_FILES.map(fresh)); }),
    caches.open(PLACES_CACHE).then(function (cache) {
      return cache.match(PLACES_FILES[0]).then(function (hit) { return hit || cache.addAll(PLACES_FILES.map(fresh)); });
    })
  ]));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) {
      return k.indexOf('stripper-') === 0 && k !== APP_CACHE && k !== PLACES_CACHE;
    }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (/\/version\.json$/.test(url.pathname)) return; // always from the network

  event.respondWith(caches.match(req, { ignoreSearch: true }).then(function (hit) {
    if (hit) return hit;
    return fetch(req).catch(function () {
      if (req.mode === 'navigate') return caches.match('index.html');
      return Response.error();
    });
  }));
});
