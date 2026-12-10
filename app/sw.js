/* Service worker: caches the app files only (never the guest list).
 * Network first (bypassing the browser's HTTP cache), so a fix pushed on event day
 * reaches phones on the next open. On weak signal it falls back to the saved copy after 4 s. */
var CACHE = 'seatfinder-shell-v1';
var SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'search.js', 'floor.js', 'version.js', 'config.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
var NET_TIMEOUT_MS = 4000;

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(SHELL.map(function (u) { return new Request(u, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function fromCache(req) {
  return caches.match(req, { ignoreSearch: true }).then(function (hit) {
    return hit || (req.mode === 'navigate' ? caches.match('index.html') : undefined);
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  var url = new URL(req.url);
  // Only our own app files. The guest list (script.google.com) is never cached.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  e.respondWith(new Promise(function (resolve) {
    var done = false;
    var finish = function (res) { if (!done && res) { done = true; resolve(res); } };

    var timer = setTimeout(function () {
      fromCache(req).then(function (hit) { if (hit) finish(hit); });
    }, NET_TIMEOUT_MS);

    // A navigate Request cannot take options, so fetch by URL.
    fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(function (res) {
      clearTimeout(timer);
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      finish(res);
    }).catch(function () {
      clearTimeout(timer);
      fromCache(req).then(function (hit) { finish(hit || Response.error()); });
    });
  }));
});
