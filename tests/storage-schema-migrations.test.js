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

function readStoredEnvelope(localStorage) {
    let value = localStorage.getItem('stillwaters_master');
    if (value.startsWith('SWLZW2:')) {
        const separator = value.indexOf(':', 'SWLZW2:'.length);
        const codeCount = Number(value.slice('SWLZW2:'.length, separator));
        const binary = atob(value.slice(separator + 1));
        const codes = [];
        for (let i = 0; i < codeCount; i += 2) {
            const offset = (i / 2) * 3;
            codes.push((binary.charCodeAt(offset) << 4)
                | (binary.charCodeAt(offset + 1) >>> 4));
            if (i + 1 < codeCount) {
                codes.push(((binary.charCodeAt(offset + 1) & 15) << 8)
                    | binary.charCodeAt(offset + 2));
            }
        }
        const dictionary = Array.from({ length: 256 }, (_, i) => String.fromCharCode(i));
        let nextCode = 256;
        let phrase = dictionary[codes[0]];
        let output = phrase;
        for (let i = 1; i < codes.length; i++) {
            const code = codes[i];
            const entry = dictionary[code] !== undefined
                ? dictionary[code]
                : code === nextCode ? phrase + phrase[0] : undefined;
            assert.notEqual(entry, undefined);
            output += entry;
            if (nextCode < 4096) dictionary[nextCode++] = phrase + entry[0];
            phrase = entry;
        }
        const bytes = Uint8Array.from(output, char => char.charCodeAt(0));
        value = new TextDecoder().decode(bytes);
    } else if (value.startsWith('SWLZW1:')) {
        const binary = atob(value.slice('SWLZW1:'.length));
        const codes = [];
        for (let i = 0; i < binary.length; i += 2) {
            codes.push((binary.charCodeAt(i) << 8) | binary.charCodeAt(i + 1));
        }
        const dictionary = Array.from({ length: 256 }, (_, i) => String.fromCharCode(i));
        let nextCode = 256;
        let phrase = dictionary[codes[0]];
        let output = phrase;
        for (let i = 1; i < codes.length; i++) {
            const code = codes[i];
            const entry = dictionary[code] !== undefined
                ? dictionary[code]
                : code === nextCode ? phrase + phrase[0] : undefined;
            assert.notEqual(entry, undefined);
            output += entry;
            if (nextCode < 65535) dictionary[nextCode++] = phrase + entry[0];
            phrase = entry;
        }
        const bytes = Uint8Array.from(output, char => char.charCodeAt(0));
        value = new TextDecoder().decode(bytes);
    }
    return JSON.parse(value);
}

test('schema v4 imports migrate through v7 without losing existing records', () => {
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
    assert.equal(saved.schemaVersion, 7);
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
    assert.equal(saved.schemaVersion, 7);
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

test('schema v6 currency migration preserves amounts and records legacy codes', () => {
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
    assert.equal(saved.schemaVersion, 7);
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
    assert.match(result.message, /no migration path from schema version 2 to 7/);
    assert.equal(harness.localStorage.getItem('stillwaters_master'), null);
});
