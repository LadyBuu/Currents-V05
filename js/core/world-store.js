/**
 * Keeps the saved world in IndexedDB, which has no 5 MB ceiling.
 *
 * storage.js stays synchronous: it reads from a copy held here and writes go
 * to the database behind it. prepare() fills the copy before any page script
 * runs (see world-boot.js). A tiny revision number in localStorage tells other
 * tabs that the world changed.
 *
 * Without IndexedDB (or in Node tests) storage.js keeps using localStorage.
 */
(function () {
    'use strict';

    var KEY = 'stillwaters_master';
    var BACKUP_KEY = 'stillwaters_master_backup';
    var REV_KEY = 'world_revision';
    var DB_NAME = 'worldbuilder';
    var STORE = 'world';

    var db = null;
    var active = false;
    var text = null;      // what storage.js sees
    var durableText = null;
    var head = null;      // revision of the latest write issued
    var durableRev = null;
    var pending = 0;
    var lastError = null;
    var waiting = [];
    var errorListeners = [];

    function newRev() {
        return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    }

    function published() {
        try { return localStorage.getItem(REV_KEY); } catch (e) { return null; }
    }

    function open() {
        return new Promise(function (resolve, reject) {
            var request = indexedDB.open(DB_NAME, 1);
            request.onupgradeneeded = function () { request.result.createObjectStore(STORE); };
            request.onsuccess = function () { resolve(request.result); };
            request.onerror = function () { reject(request.error); };
        });
    }

    function read() {
        return new Promise(function (resolve, reject) {
            var request = db.transaction(STORE).objectStore(STORE).get('current');
            request.onsuccess = function () { resolve(request.result || null); };
            request.onerror = function () { reject(request.error); };
        });
    }

    /**
     * Writes one revision. The put and commit are issued at once, not after a
     * read: a callback might never run if the page is closing.
     */
    function write(value, rev) {
        // Anything wrong right away throws here, so the save reports failure.
        var tx = db.transaction(STORE, 'readwrite');
        var done = new Promise(function (resolve, reject) {
            tx.oncomplete = function () { resolve(); };
            tx.onabort = function () { reject(tx.error || new Error('Save was aborted.')); };
        });
        tx.objectStore(STORE).put({ rev: rev, savedAt: new Date().toISOString(), text: value }, 'current');
        if (tx.commit) tx.commit();
        return done;
    }

    function publish(rev) {
        try {
            if (rev === null) localStorage.removeItem(REV_KEY);
            else localStorage.setItem(REV_KEY, rev);
        } catch (e) { /* other tabs just miss the hint */ }
    }

    function settle() {
        if (pending) return;
        var done = waiting;
        waiting = [];
        done.forEach(function (resolve) { resolve(!lastError); });
    }

    function setItem(value) {
        var rev = newRev();
        var written = write(value, rev);
        head = rev;
        text = value;
        pending++;
        // Announced now so another tab cannot save over this one meanwhile.
        publish(rev);
        written.then(function () {
            durableRev = rev;
            durableText = value;
            lastError = null;
            pending--;
            settle();
        }, function (error) {
            if (published() === rev) publish(durableRev);
            head = durableRev;
            text = durableText;
            lastError = error;
            pending--;
            errorListeners.forEach(function (listener) { listener(error); });
            settle();
        });
    }

    /** Resolves true once every issued write is on disk, false if one failed. */
    function flush() {
        if (!pending) return Promise.resolve(!lastError);
        return new Promise(function (resolve) { waiting.push(resolve); });
    }

    /** Re-reads the database, for when another tab has saved. */
    function refresh() {
        return flush().then(read).then(function (record) {
            if (!record) return;
            text = durableText = record.text;
            head = durableRev = record.rev;
        });
    }

    function adopt(record) {
        text = durableText = record.text;
        head = durableRev = record.rev;
        publish(record.rev);
    }

    /** First run: copy the old save across, check it, then retire it to a backup. */
    function moveFromLocalStorage(legacy) {
        var rev = newRev();
        return write(legacy, rev).then(read).then(function (record) {
            if (!record || record.text !== legacy) throw new Error('The copied world did not match.');
            localStorage.removeItem(KEY);
            try {
                localStorage.setItem(BACKUP_KEY, legacy);
            } catch (e) {
                localStorage.setItem(KEY, legacy);
            }
            adopt(record);
        });
    }

    function load() {
        return open().then(function (opened) {
            db = opened;
            return read();
        }).then(function (record) {
            var legacy = localStorage.getItem(KEY);
            if (record) {
                adopt(record);
                return null;
            }
            if (published() !== null) {
                // The world used to be here and is gone. Never let storage.js
                // interpret this as a first run and install an empty default world.
                var backup = localStorage.getItem(BACKUP_KEY) || legacy;
                if (!backup) {
                    throw new Error(
                        'The saved world is missing from IndexedDB and no local backup is available. ' +
                        'The page was stopped to avoid replacing your data with an empty world.'
                    );
                }
                if (!window.confirm('The saved world is missing from the browser database. ' +
                    'Restore the older backup made when it was moved? It may be out of date.')) {
                    throw new Error(
                        'The saved world is missing from IndexedDB. Backup restoration was declined; no data was changed.'
                    );
                }
                return moveFromLocalStorage(backup);
            }
            return legacy === null ? null : moveFromLocalStorage(legacy);
        }).then(function () {
            active = true;
            if (navigator.storage && navigator.storage.persist) {
                navigator.storage.persist().catch(function () { /* best effort */ });
            }
        });
    }

    var preparing = null;
    function prepare() {
        if (preparing) return preparing;
        if (!window.indexedDB) return (preparing = Promise.resolve());
        preparing = load().catch(function (error) {
            // Before the first move, the old storage is still the real one.
            if (published() === null) {
                console.error('world-store.js: staying on localStorage:', error);
                return;
            }
            throw error;
        });
        return preparing;
    }

    window.addEventListener('storage', function (event) {
        if (!active || event.key !== REV_KEY || event.newValue === head) return;
        refresh().then(function () {
            window.dispatchEvent(new CustomEvent('worldStoreChanged'));
        });
    });

    window.WorldStore = {
        prepare: prepare,
        active: function () { return active; },
        getItem: function () { return text; },
        setItem: setItem,
        isStale: function () {
            var rev = published();
            return rev !== null && rev !== head;
        },
        flush: flush,
        refresh: refresh,
        onError: function (listener) { errorListeners.push(listener); }
    };
})();
