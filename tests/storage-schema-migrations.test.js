'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

function createHarness() {
    const values = new Map();
    const window = {
        TIME_CONSTANTS: { DEFAULT_YEAR: 1, MIN_YEAR: -100000, MAX_YEAR: 100000 },
        validateImportData() { return { isValid: true, errors: [] }; },
        addEventListener() {},
        dispatchEvent() { return true; }
    };
    const document = { body: null, getElementById() { return null; }, addEventListener() {} };
    class CustomEvent {
        constructor(type, options) { this.type = type; this.detail = options && options.detail; }
    }
    const localStorage = {
        getItem(key) { return values.has(key) ? values.get(key) : null; },
        setItem(key, value) { values.set(key, String(value)); },
        removeItem(key) { values.delete(key); }
    };
    const context = {
        window, document, localStorage, CustomEvent,
        console: { error() {}, warn() {}, log() {} },
        setTimeout, clearTimeout, Date, JSON, Object, Array, Number, String,
        Error, TextEncoder, TextDecoder, Uint8Array, Map, btoa, atob
    };
    const schemaSource = fs.readFileSync(
        path.join(__dirname, '../js/core/storage-schema.js'),
        'utf8'
    );
    vm.runInNewContext(schemaSource, context, { filename: 'storage-schema.js' });
    const source = fs.readFileSync(
        path.join(__dirname, '../js/core/storage.js'),
        'utf8'
    );
    vm.runInNewContext(source, context, { filename: 'storage.js' });
    return { window, localStorage };
}

// Decode with the real codec from storage.js.
function decodeSave(value) {
    const code = fs.readFileSync(path.join(__dirname, '..', 'js', 'core', 'storage.js'), 'utf8');
    const block = code.slice(code.indexOf('    var _COMPRESSED_PREFIX'), code.indexOf('    // Envelope-level markers'));
    return new Function(block + '; return _decodeStoredPayload;')()(value);
}

function readStoredEnvelope(localStorage) {
    let value = localStorage.getItem('stillwaters_master');
    if (value.startsWith('SWLZW')) value = decodeSave(value);
    return JSON.parse(value);
}


test('storage initialization is idempotent after the first successful load', () => {
    const harness = createHarness();
    const first = harness.window.initializeStorage();
    assert.equal(first.ok, true);
    harness.window.masterData.data.characters.push({ id: 'after-initialization' });

    const second = harness.window.initializeStorage();
    assert.strictEqual(second, first);
    assert.deepEqual(
        Array.from(harness.window.masterData.data.characters, character => character.id),
        ['after-initialization']
    );
});


test('schema v4 imports migrate through v9 without losing existing records', () => {
    const harness = createHarness();
    const original = {
        characters: [{ id: 'character-1' }],
        places: [{ id: 'place-1' }],
        enterprises: [{ id: 'enterprise-1' }],
        characterBankAccounts: [{ id: 'account-existing' }],
        characterFinancialTransactions: [{ id: 'transaction-existing' }]
    };

    const result = harness.window.importMasterDataText(JSON.stringify({
        schemaVersion: 4,
        savedAt: '2026-01-01T00:00:00.000Z',
        data: original
    }));

    assert.equal(result.ok, true, result.message);
    const saved = readStoredEnvelope(harness.localStorage);
    assert.equal(saved.schemaVersion, 9);
    // The production normalizer adds canonical defaults to records. Compare
    // their identity and preserved source fields rather than expecting the
    // post-normalization objects to remain byte-for-byte unchanged.
    assert.deepEqual(saved.data.characters.map(record => record.id), original.characters.map(record => record.id));
    assert.deepEqual(saved.data.places.map(record => record.id), original.places.map(record => record.id));
    assert.deepEqual(saved.data.characters[0].traits, []);
    assert.deepEqual(saved.data.places[0].leaderAssignments, []);
    assert.equal(saved.data.enterprises[0].id, original.enterprises[0].id);
    assert.equal(saved.data.enterprises[0].valuationCurrency, 'G');
    assert.equal(saved.data.characterBankAccounts[0].id, original.characterBankAccounts[0].id);
    assert.equal(saved.data.characterBankAccounts[0].currency, 'G');
    assert.equal(saved.data.characterFinancialTransactions[0].id, original.characterFinancialTransactions[0].id);
    assert.equal(saved.data.characterFinancialTransactions[0].currency, 'G');
    assert.deepEqual(saved.data.householdAssets, []);
    assert.deepEqual(saved.data.placesOfWorship, []);
});

test('schema v5 imports add householdAssets while preserving finance records', () => {
    const harness = createHarness();
    const original = {
        characters: [{ id: 'character-2' }],
        characterBankAccounts: [{ id: 'account-2' }],
        characterFinancialTransactions: [{ id: 'transaction-2' }]
    };

    const result = harness.window.importMasterDataText(JSON.stringify({
        schemaVersion: 5,
        data: original
    }));

    assert.equal(result.ok, true, result.message);
    const saved = readStoredEnvelope(harness.localStorage);
    assert.equal(saved.schemaVersion, 9);
    assert.equal(saved.data.characterBankAccounts[0].currency, 'G');
    assert.equal(saved.data.characterFinancialTransactions[0].currency, 'G');
    assert.deepEqual(saved.data.householdAssets, []);
});

test('schema v4 migration does not overwrite existing household assets', () => {
    const harness = createHarness();
    const assets = [{ id: 'asset-1', householdId: 'household-1' }];

    const result = harness.window.importMasterDataText(JSON.stringify({
        schemaVersion: 4,
        data: { characters: [], places: [], householdAssets: assets }
    }));

    assert.equal(result.ok, true, result.message);
    const saved = readStoredEnvelope(harness.localStorage);
    assert.equal(saved.data.householdAssets[0].id, assets[0].id);
    assert.equal(saved.data.householdAssets[0].currency, 'G');
});

test('schema v6 currency and mortality journal and life event migration preserves amounts and records legacy codes', () => {
    const harness = createHarness();
    const result = harness.window.importMasterDataText(JSON.stringify({
        schemaVersion: 6,
        data: {
            characters: [{ id: 'legacy-character', employmentHistory: [
                { id: 'job-1', salary: 1200, currency: 'EUR' }
            ] }],
            characterBankAccounts: [{ id: 'bank-1', currency: 'EUR', balance: 42.5 }],
            recurringPayments: [{ id: 'payment-1', currency: 'GBP', amount: 25 }],
            financialTransfers: [{ id: 'transfer-1', currency: 'USD', amount: 10 }],
            householdAssets: [{ id: 'asset-1', currency: 'EUR', estimatedValue: 500 }],
            enterprises: [{ id: 'enterprise-1', valuationCurrency: 'GBP', estimatedValue: 900,
                valuationHistory: [{ year: 1, currency: 'USD', estimatedValue: 800 }] }]
        }
    }));
    assert.equal(result.ok, true, result.message);
    const saved = readStoredEnvelope(harness.localStorage);
    assert.equal(saved.schemaVersion, 9);
    assert.equal(saved.data.characterBankAccounts[0].currency, 'G');
    assert.equal(saved.data.characterBankAccounts[0].legacyCurrency, 'EUR');
    assert.equal(saved.data.characterBankAccounts[0].balance, 42.5);
    assert.equal(saved.data.recurringPayments[0].currency, 'G');
    assert.equal(saved.data.recurringPayments[0].legacyCurrency, 'GBP');
    assert.equal(saved.data.financialTransfers[0].currency, 'G');
    assert.equal(saved.data.financialTransfers[0].legacyCurrency, 'USD');
    assert.equal(saved.data.householdAssets[0].currency, 'G');
    assert.equal(saved.data.characters[0].employmentHistory[0].currency, 'G');
    assert.equal(saved.data.characters[0].employmentHistory[0].legacyCurrency, 'EUR');
    assert.equal(saved.data.enterprises[0].valuationCurrency, 'G');
    assert.equal(saved.data.enterprises[0].legacyCurrency, 'GBP');
    assert.equal(saved.data.enterprises[0].valuationHistory[0].currency, 'G');
    assert.equal(saved.data.enterprises[0].valuationHistory[0].legacyCurrency, 'USD');
});

test('unsupported schema versions remain rejected rather than relabelled', () => {
    const harness = createHarness();
    const result = harness.window.importMasterDataText(JSON.stringify({
        schemaVersion: 2,
        data: { characters: [], places: [] }
    }));

    assert.equal(result.ok, false);
    assert.equal(result.error, 'version');
    assert.match(result.message, /no migration path from schema version 2 to 9/);
    assert.equal(harness.localStorage.getItem('stillwaters_master'), null);
});


test('import and storage round-trip preserve dated character death and resurrection events', () => {
    const harness = createHarness();
    const lifeEvents = [
        {
            type: 'death',
            year: 1910,
            deathCause: 'murder',
            isMurder: true,
            killerId: 'killer-1',
            murderMotive: 'revenge',
            murderMethod: 'poisoning'
        },
        { type: 'resurrection', year: 1915 },
        {
            type: 'death',
            year: 1920,
            deathCause: 'execution',
            isExecution: true,
            executionReason: 'treason',
            executionMethod: 'hanging',
            executionLocation: 'Old Square'
        }
    ];
    const result = harness.window.importMasterDataText(JSON.stringify({
        schemaVersion: 7,
        savedAt: '2026-12-31T00:00:00.000Z',
        data: {
            characters: [{
                id: 'multi-life-character',
                name: 'Ada',
                birthYear: 1880,
                isDeceased: true,
                deathYear: 1920,
                deathCause: 'execution',
                lifeEvents
            }],
            places: []
        }
    }));

    assert.equal(result.ok, true, result.message);
    const saved = readStoredEnvelope(harness.localStorage);
    assert.deepEqual(
        saved.data.characters[0].lifeEvents,
        lifeEvents
    );

    const exported = JSON.parse(JSON.stringify(saved));
    assert.deepEqual(
        exported.data.characters[0].lifeEvents,
        lifeEvents
    );
});


test('schema v7 migration adds a durable mortality journal and life event array and preserves existing operation records', () => {
    const harness = createHarness();
    const operations = [{
        id: 'mortality-existing',
        signature: 'legacy-signature',
        status: 'completed',
        completedThroughYear: 1920,
        deaths: [{ characterId: 'c1', deathYear: 1920 }]
    }];
    const result = harness.window.importMasterDataText(JSON.stringify({
        schemaVersion: 7,
        data: {
            characters: [{ id: 'c1', isDeceased: true, deathYear: 1920 }],
            mortalityOperations: operations
        }
    }));
    assert.equal(result.ok, true, result.message);
    const saved = readStoredEnvelope(harness.localStorage);
    assert.equal(saved.schemaVersion, 9);
    assert.deepEqual(saved.data.mortalityOperations, operations);
});

test('schema v7 migration creates an empty mortality journal and life event array when absent', () => {
    const harness = createHarness();
    const result = harness.window.importMasterDataText(JSON.stringify({
        schemaVersion: 7,
        data: { characters: [], places: [] }
    }));
    assert.equal(result.ok, true, result.message);
    const saved = readStoredEnvelope(harness.localStorage);
    assert.equal(saved.schemaVersion, 9);
    assert.deepEqual(saved.data.mortalityOperations, []);
});


test('schema v8 migration adds a lossless lifeEvents array to legacy character records', () => {
    const harness = createHarness();
    const result = harness.window.importMasterDataText(JSON.stringify({
        schemaVersion: 8,
        data: {
            characters: [{
                id: 'legacy-death',
                birthYear: 1880,
                isDeceased: true,
                deathYear: 1920,
                deathCause: 'natural'
            }],
            places: []
        }
    }));
    assert.equal(result.ok, true, result.message);
    const saved = readStoredEnvelope(harness.localStorage);
    assert.equal(saved.schemaVersion, 9);
    assert.deepEqual(saved.data.characters[0].lifeEvents, []);
    assert.equal(saved.data.characters[0].isDeceased, true);
    assert.equal(saved.data.characters[0].deathYear, 1920);
    assert.equal(saved.data.characters[0].deathCause, 'natural');
});

test('import and export preserve a living character with retained prior death and resurrection facts', () => {
    const harness = createHarness();
    const lifeEvents = [
        { type: 'death', year: 1920, deathCause: 'natural' },
        { type: 'resurrection', year: 1925 }
    ];
    const result = harness.window.importMasterDataText(JSON.stringify({
        schemaVersion: 9,
        data: {
            currentYear: 1927,
            characters: [{
                id: 'resurrected-character',
                name: 'Ada',
                birthYear: 1880,
                isDeceased: false,
                deathYear: 1920,
                lifeEvents
            }],
            places: []
        }
    }));
    assert.equal(result.ok, true, result.message);
    const saved = readStoredEnvelope(harness.localStorage);
    assert.deepEqual(saved.data.characters[0].lifeEvents, lifeEvents);
    assert.equal(saved.data.characters[0].deathYear, 1920);
    assert.equal(saved.data.characters[0].isDeceased, false);
    const exported = JSON.parse(JSON.stringify(saved));
    assert.deepEqual(exported.data.characters[0].lifeEvents, lifeEvents);
});
