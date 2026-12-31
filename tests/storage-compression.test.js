'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
    path.join(__dirname, '..', 'js', 'core', 'storage.js'),
    'utf8'
);
const start = source.indexOf("    var _COMPRESSED_PREFIX");
const end = source.indexOf("    // Envelope-level markers", start);
assert.ok(start >= 0 && end > start, 'storage compression block must exist');

const context = {
    window: {},
    TextEncoder,
    TextDecoder,
    Uint8Array,
    Map,
    Array,
    Number,
    Math,
    isFinite,
    btoa,
    atob
};
vm.runInNewContext(
    source.slice(start, end)
        + '\nthis.codec = { encode: _encodeStoredPayload, decode: _decodeStoredPayload, compress: _lzwCompress };',
    context
);

test('packed LZW compression round-trips large UTF-8 save payloads', () => {
    const payload = JSON.stringify({
        characters: Array.from({ length: 1800 }, (_, index) => ({
            id: 'character-' + index,
            name: 'A repeated character name',
            biography: 'A repeated biography with some distinct text ' + (index % 37),
            notes: 'Historical records, household membership, relationships and dated events.'
        })),
        metadata: { version: 6, currentYear: 1924 }
    });
    const encoded = context.codec.encode(payload);
    assert.ok(encoded.startsWith('SWLZW3:'));
    assert.ok(encoded.length < payload.length * 0.15,
        'save should be a small fraction of the raw JSON');
    assert.equal(context.codec.decode(encoded), payload);
});

test('legacy SWLZW1 saves remain readable', () => {
    const payload = JSON.stringify({
        message: 'Legacy save payload',
        repeated: 'relationship-household-history-'.repeat(120)
    });
    const bytes = new TextEncoder().encode(payload);
    const dictionary = new Map();
    for (let i = 0; i < 256; i++) dictionary.set(String.fromCharCode(i), i);
    let nextCode = 256;
    const codes = [];
    let phrase = '';
    for (let i = 0; i < bytes.length; i++) {
        const symbol = String.fromCharCode(bytes[i]);
        const combined = phrase + symbol;
        if (dictionary.has(combined)) phrase = combined;
        else {
            if (phrase) codes.push(dictionary.get(phrase));
            if (nextCode < 65535) dictionary.set(combined, nextCode++);
            phrase = symbol;
        }
    }
    if (phrase) codes.push(dictionary.get(phrase));
    let binary = '';
    for (let i = 0; i < codes.length; i += 4096) {
        const chunk = codes.slice(i, i + 4096);
        const output = new Array(chunk.length * 2);
        for (let j = 0; j < chunk.length; j++) {
            output[j * 2] = (chunk[j] >>> 8) & 255;
            output[j * 2 + 1] = chunk[j] & 255;
        }
        binary += String.fromCharCode(...output);
    }
    const legacy = 'SWLZW1:' + btoa(binary);
    assert.equal(context.codec.decode(legacy), payload);
});

test('raw legacy JSON remains readable', () => {
    const payload = JSON.stringify({ data: { currentYear: 1924 } });
    assert.equal(context.codec.decode(payload), payload);
});

test('random text survives the dictionary growing and filling', () => {
    let seed = 7;
    let payload = '';
    const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789{}":,é☃';
    for (let i = 0; i < 400000; i++) {
        seed = (seed * 48271) % 2147483647;
        payload += alphabet[seed % alphabet.length];
    }
    for (const sample of ['', 'a', 'aaaaaaaaaa', payload]) {
        const raw = context.codec.compress(sample);
        assert.equal(context.codec.decode(raw), sample);
    }
});

test('SWLZW2 saves written before this format remain readable', () => {
    // "ab" packed as two 12-bit codes.
    const legacy = 'SWLZW2:2:' + btoa(String.fromCharCode(0x06, 0x10, 0x62));
    assert.equal(context.codec.decode(legacy), 'ab');
});
