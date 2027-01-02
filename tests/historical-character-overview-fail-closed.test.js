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

    assert.match(source, /function buildOverviewModel\(characterId, snapshotYear\)/,
        'overview view-model accepts a selected year');
    assert.match(source, /if \(historicalYear\)\s*\{\s*if \(typeof CQ\.getCharacterAtYear !== 'function'\) return null;/,
        'missing historical query support must omit the row');
    assert.match(source, /historicalOther = CQ\.getCharacterAtYear\(id, snapshotYear\);\s*if \(!historicalOther\) return null;/,
        'missing selected-year records must omit the row');
    assert.match(source, /var other = historicalYear \? historicalOther : CQ\.getCharacterSummary\(id\);/,
        'current summaries are only valid for non-historical calls');
});

test('historical Overview never falls back to the current relationship list', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-view-models.js'),
        'utf8'
    );

    assert.match(source,
        /if \(historicalYear\) \{\s*if \(typeof RQ\.getForCharacterAtYear === 'function'\) \{\s*relationshipRecords = RQ\.getForCharacterAtYear\(characterId, snapshotYear\) \|\| \[\];\s*\}\s*\} else if \(typeof RQ\.getForCharacter === 'function'\) \{\s*relationshipRecords = RQ\.getForCharacter\(characterId\) \|\| \[\];\s*\}/,
        'selected-year calls must not downgrade to current relationship records');
});
