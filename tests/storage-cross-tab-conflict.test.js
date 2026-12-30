'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

// Decode with the real codec from storage.js.
function readStored(harness) {
    const code = fs.readFileSync(path.join(__dirname, '..', 'js', 'core', 'storage.js'), 'utf8');
    const block = code.slice(code.indexOf('    var _COMPRESSED_PREFIX'), code.indexOf('    // Envelope-level markers'));
    const decode = new Function(block + '; return _decodeStoredPayload;')();
    return JSON.parse(decode(harness.localStorage.getItem('stillwaters_master')));
}

function createStorageHarness(initialEnvelope) {
    const values = new Map();
    if (initialEnvelope) values.set('stillwaters_master', JSON.stringify(initialEnvelope));

    const listeners = {};
    const localStorage = {
        getItem(key) { return values.has(key) ? values.get(key) : null; },
        setItem(key, value) { values.set(key, String(value)); },
        removeItem(key) { values.delete(key); }
    };
    const window = {
        TIME_CONSTANTS: { DEFAULT_YEAR: 1 },
        STORAGE_SCHEMA_VERSION: 4,
        createDefaultMasterDataOverride() {
            return { schemaVersion: 4, savedAt: null, data: { characters: [], places: [] } };
        },
        normalizeMasterData(envelope) { return envelope; },
        addEventListener(type, callback) {
            (listeners[type] || (listeners[type] = [])).push(callback);
        },
        dispatchEvent() { return true; }
    };
    const document = {
        body: null,
        getElementById() { return null; },
        addEventListener() {}
    };
    class CustomEvent {
        constructor(type, options) {
            this.type = type;
            this.detail = options && options.detail;
        }
    }

    const context = {
        window, document, localStorage, CustomEvent,
        console: { error() {}, warn() {}, log() {} },
        setTimeout, clearTimeout, Date, JSON, Object, Array, Number, String,
        Error, TextEncoder, TextDecoder, Uint8Array, Map, btoa, atob
    };
    const source = fs.readFileSync(
        path.join(__dirname, '../js/core/storage.js'),
        'utf8'
    );
    vm.runInNewContext(source, context, { filename: 'storage.js' });

    return {
        window,
        localStorage,
        listeners,
        initialize: () => window.initializeStorage()
    };
}

function envelope(data) {
    return { schemaVersion: 4, savedAt: '2026-12-07T00:00:00.000Z', data };
}

test('debounced save refuses to overwrite a newer cross-tab payload until explicitly resolved', async () => {
    const harness = createStorageHarness(envelope({
        characters: [{ id: 'local-character' }],
        places: []
    }));
    assert.equal(harness.initialize().ok, true);

    harness.window.masterData.data.localEdit = 'keep this';
    harness.window.markDataDirty();

    const remotePayload = JSON.stringify(envelope({
        characters: [{ id: 'remote-character' }],
        places: [],
        remoteEdit: 'newer tab'
    }));
    harness.localStorage.setItem('stillwaters_master', remotePayload);

    await new Promise(resolve => setTimeout(resolve, 160));

    assert.equal(
        harness.localStorage.getItem('stillwaters_master'),
        remotePayload,
        'the ordinary debounced save must not overwrite the remote payload'
    );
    assert.equal(harness.window.hasUnsavedChanges(), true);
    assert.equal(harness.window.hasCrossTabConflict(), true);

    const resolution = harness.window.resolveCrossTabConflict('keep-local');
    assert.equal(resolution.ok, true);
    assert.equal(resolution.choice, 'keep-local');

    const saved = readStored(harness);
    assert.equal(saved.data.localEdit, 'keep this');
    assert.equal(saved.data.remoteEdit, undefined);
    assert.equal(harness.window.hasUnsavedChanges(), false);
    assert.equal(harness.window.hasCrossTabConflict(), false);
});

test('cross-tab conflict reload adopts the latest stored payload and refreshes the write baseline', () => {
    const harness = createStorageHarness(envelope({
        characters: [{ id: 'original' }],
        places: []
    }));
    assert.equal(harness.initialize().ok, true);

    harness.window.masterData.data.characters[0].id = 'local-unsaved';
    harness.window.markDataDirty();

    const remotePayload = JSON.stringify(envelope({
        characters: [{ id: 'remote' }],
        places: []
    }));
    harness.localStorage.setItem('stillwaters_master', remotePayload);

    // Trigger the same storage event the browser sends to another tab.
    harness.listeners.storage[0]({
        key: 'stillwaters_master',
        newValue: remotePayload,
        oldValue: null
    });

    return new Promise(resolve => setTimeout(resolve, 160)).then(() => {
        const result = harness.window.resolveCrossTabConflict('reload');
        assert.equal(result.ok, true);
        assert.equal(harness.window.masterData.data.characters[0].id, 'remote');
        assert.equal(harness.window.hasCrossTabConflict(), false);

        harness.window.masterData.data.localEdit = 'after reload';
        assert.equal(harness.window.saveMasterData(), true);
        const saved = readStored(harness);
        assert.equal(saved.data.localEdit, 'after reload');
    });
});
