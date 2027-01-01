/**
 * Runs the page's scripts once the saved world has been read.
 *
 * Scripts marked type="text/world" are skipped by the browser. This loads the
 * world, then runs them in document order, and only then calls their
 * DOMContentLoaded and load listeners. To them it looks like a normal page
 * load. Must be the last script in the page.
 */
(function () {
    'use strict';

    function fail(error) {
        console.error('world-boot.js:', error);
        var box = document.createElement('div');
        box.setAttribute('role', 'alert');
        box.style.cssText = 'position:fixed;inset:auto 0 0 0;z-index:99999;padding:1rem;background:#7f1d1d;color:#fff;font:14px sans-serif';
        box.textContent = 'The saved world could not be opened, so nothing was changed. ' +
            'Close other tabs and reload. (' + (error && error.message || error) + ')';
        document.body.appendChild(box);
    }

    function banner() {
        if (document.getElementById('worldSaveError')) return;
        var box = document.createElement('div');
        box.id = 'worldSaveError';
        box.setAttribute('role', 'alert');
        box.style.cssText = 'position:fixed;inset:auto 0 0 0;z-index:99999;padding:.75rem 1rem;background:#7f1d1d;color:#fff;font:14px sans-serif';
        box.textContent = 'The last change could not be saved. Export your data before closing this page.';
        box.onclick = function () { box.remove(); };
        document.body.appendChild(box);
    }

    function run(scripts) {
        var queued = [];
        var realDocumentAdd = document.addEventListener;
        var realWindowAdd = window.addEventListener;
        function capture(target, real, type) {
            return function (name, listener, options) {
                if (name === type && listener) queued.push({ type: type, target: target, listener: listener });
                else real.call(target, name, listener, options);
            };
        }
        document.addEventListener = capture(document, realDocumentAdd, 'DOMContentLoaded');
        window.addEventListener = capture(window, realWindowAdd, 'load');
        var realWindowDom = window.addEventListener;
        window.addEventListener = function (name, listener, options) {
            if (name === 'DOMContentLoaded' && listener) queued.push({ type: name, target: window, listener: listener });
            else realWindowDom.call(window, name, listener, options);
        };
        Object.defineProperty(document, 'readyState', { configurable: true, get: function () { return 'loading'; } });

        var chain = Promise.resolve();
        var last = Promise.resolve();
        scripts.forEach(function (placeholder) {
            var script = document.createElement('script');
            var source = placeholder.getAttribute('src');
            if (source) {
                // async=false keeps document order while downloading in parallel.
                script.async = false;
                script.src = source;
                last = new Promise(function (resolve, reject) {
                    script.onload = resolve;
                    script.onerror = function () {
                        reject(new Error('Failed to load required world script: ' + source));
                    };
                });
                chain = chain.then(function () { placeholder.replaceWith(script); });
            } else {
                var before = last;
                script.textContent = placeholder.textContent;
                chain = chain.then(function () { return before; })
                    .then(function () { placeholder.replaceWith(script); });
            }
        });

        return chain.then(function () { return last; }).then(function () {
            delete document.readyState;
            document.addEventListener = realDocumentAdd;
            window.addEventListener = realWindowAdd;
            ['DOMContentLoaded', 'load'].forEach(function (type) {
                queued.filter(function (q) { return q.type === type; }).forEach(function (q) {
                    try {
                        var event = new Event(type);
                        if (typeof q.listener === 'function') q.listener.call(q.target, event);
                        else q.listener.handleEvent(event);
                    } catch (error) {
                        setTimeout(function () { throw error; });
                    }
                });
            });
            window.worldReady = true;
        });
    }

    var scripts = Array.prototype.slice.call(document.querySelectorAll('script[type="text/world"]'));
    window.WorldStore.onError(banner);
    window.WorldStore.prepare().then(function () {
        if (typeof window.initializeStorage !== 'function') {
            throw new Error('Storage initialization is unavailable.');
        }
        var storageResult = window.initializeStorage();
        if (!storageResult || storageResult.ok !== true) {
            throw new Error(
                'Storage initialization failed: ' +
                (storageResult && (storageResult.message || storageResult.error)
                    ? (storageResult.message || storageResult.error)
                    : 'unknown error')
            );
        }
        return run(scripts);
    }).catch(fail);
})();
