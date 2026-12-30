'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
    const sandbox = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/data/spreadsheet-reader.js'), 'utf8'), sandbox);
    return sandbox.window.SpreadsheetReader;
}
const parse = (text) => JSON.parse(JSON.stringify(load().parseCsv(text)));

test('parseCsv handles BOM, quotes, and line breaks inside a cell', () => {
    assert.deepStrictEqual(parse('\uFEFFName,Notes\r\n"Ada","said ""hi"",\nthen left"\r\n'),
        [['Name', 'Notes'], ['Ada', 'said "hi",\nthen left']]);
});

test('parseCsv detects semicolon and tab delimiters', () => {
    assert.deepStrictEqual(parse('Name;Born\nAda;12'), [['Name', 'Born'], ['Ada', '12']]);
    assert.deepStrictEqual(parse('Name\tBorn\nAda\t12'), [['Name', 'Born'], ['Ada', '12']]);
});

test('parseCsv rejects an unclosed quote', () => {
    assert.throws(() => load().parseCsv('Name\n"Ada'), /unclosed quote/);
});
