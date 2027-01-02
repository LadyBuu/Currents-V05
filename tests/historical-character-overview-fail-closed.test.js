'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('historical overview rows require a selected-year character projection', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-view-models.js'),
        'utf8'
    );
    const start = source.indexOf('function buildOverviewModel(');
    const end = source.indexOf('\n    // =========================================================================', start);
    assert.notEqual(start, -1, 'overview view-model exists');
    assert.notEqual(end, -1, 'overview view-model is followed by the location view-model');
    const model = source.slice(start, end);

    assert.match(model, /if \(historicalYear\)\s*\{\s*if \(typeof CQ\.getCharacterAtYear !== 'function'\) return null;/,
        'missing historical query support must omit the row');
    assert.match(model, /historicalOther = CQ\.getCharacterAtYear\(id, snapshotYear\);\s*if \(!historicalOther\) return null;/,
        'missing selected-year records must omit the row');
    assert.match(model, /var other = historicalYear \? historicalOther : CQ\.getCharacterSummary\(id\);/,
        'current summaries are only valid for non-historical calls');
});
