'use strict';

// Caching strategy:
// - Navigations are network-first with a cache fallback, so a deployment is
//   picked up on the next visit and the shell still works offline.
// - Same-origin scripts, styles and the manifest are network-first with a
//   cache fallback and background refresh. This removes the failure mode
//   where a missed CACHE_NAME bump left clients running stale JavaScript
//   after a deployment.
// - Icons and other static assets are cache-first; they change rarely and
//   keep an explicit CACHE_NAME bump when they do.
var CACHE_NAME = 'currents-v05-shell-v4';
var APP_SHELL = [
    './',
    './index.html',
    './manifest.webmanifest',
    './icons/currents-app.svg'
];
var PRECACHE_EXTENSIONS = /\.(css|js|json|webmanifest)$/;

self.addEventListener('install', function (event) {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(function (cache) { return cache.addAll(APP_SHELL); })
            .then(function () { return self.skipWaiting(); })
    );
});

self.addEventListener('activate', function (event) {
    event.waitUntil(
        caches.keys().then(function (keys) {
            return Promise.all(keys.map(function (key) {
                if (key !== CACHE_NAME && key.indexOf('currents-v05-') === 0) {
                    return caches.delete(key);
                }
                return Promise.resolve(false);
            }));
        }).then(function () { return self.clients.claim(); })
    );
});

function cacheable(response) {
    return response && response.ok;
}

function updateCache(request, response) {
    if (!cacheable(response)) return;
    caches.open(CACHE_NAME).then(function (cache) { cache.put(request, response.clone()); });
}

self.addEventListener('fetch', function (event) {
    var request = event.request;
    if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

    if (request.mode === 'navigate') {
        event.respondWith(
            fetch(request).then(function (response) {
                updateCache(request, response);
                return response;
            }).catch(function () {
                return caches.match(request).then(function (cached) {
                    return cached || caches.match('./index.html');
                });
            })
        );
        return;
    }

    var url = new URL(request.url);
    var isScriptOrStyle = PRECACHE_EXTENSIONS.test(url.pathname) || url.pathname.endsWith('/manifest.webmanifest');

    if (isScriptOrStyle) {
        // Network-first: a deployment always wins over the cached copy.
        event.respondWith(
            fetch(request).then(function (response) {
                updateCache(request, response);
                return response;
            }).catch(function () {
                return caches.match(request);
            })
        );
        return;
    }

    // Cache-first for rarely changing assets (icons, images).
    event.respondWith(
        caches.match(request).then(function (cached) {
            var network = fetch(request).then(function (response) {
                updateCache(request, response);
                return response;
            });
            return cached || network;
        })
    );
});
