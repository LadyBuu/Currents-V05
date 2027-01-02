'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('historical Family model refuses incomplete selected-year query support', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-view-models.js'),
        'utf8'
    );

    const modelStart = source.indexOf('function buildFamilyModel(characterId, snapshotYear)');
    const modelEnd = source.indexOf('// LOCATION', modelStart);
    assert.ok(modelStart >= 0 && modelEnd > modelStart, 'Family model source is present');
    const model = source.slice(modelStart, modelEnd);

    assert.match(model, /if \(readOnlySnapshot\)\s*\{[\s\S]*?var historicalQueries = \[/,
        'historical query preflight runs for read-only historical snapshots');
    for (const api of [
        'getCharacterAtYear',
        'getParentsAtYear',
        'getBiologicalParentIdsAtYear',
        'getBiologicalChildIdsAtYear',
        'getLegalChildIdsAtYear',
        'getSiblingsAtYear',
        'getLegalParentIdsAtYear',
        'getGrandchildIdsAtYear',
        'isOrphanAtYear',
        'getActiveAdoptionsForAdopterAtYear',
        'getActiveAdoptionsForChildAtYear'
    ]) {
        assert.match(model, new RegExp("'" + api + "'"), api + ' is required');
    }
    assert.match(model, /typeof historicalQueries\[hq\]\[0\]\[historicalQueries\[hq\]\[1\]\] !== 'function'[\s\S]*?return null;/,
        'missing historical query support makes the model unavailable');
});

test('historical child-coverage classification uses selected-year parent projections', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-view-models.js'),
        'utf8'
    );

    assert.match(source,
        /summary = \(typeof snapshotYear === 'number' && typeof CQ\.getCharacterAtYear === 'function'\)\s*\? CQ\.getCharacterAtYear\(bioParents\[i\], snapshotYear\) : CQ\.getCharacterSummary\(bioParents\[i\]\);/,
        'parent gender classification must not use a live summary for a historical snapshot');
});

test('historical Overview requires a selected-year projection for its subject', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-view-models.js'),
        'utf8'
    );

    assert.match(source,
        /var summary = historicalYear\s*\? \(typeof CQ\.getCharacterAtYear === 'function'\s*\? CQ\.getCharacterAtYear\(characterId, snapshotYear\) : null\)\s*: CQ\.getCharacterSummary\(characterId\);/,
        'historical Overview must not use a live subject summary');
});

test('Family tab explains when a historical snapshot is unavailable', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'tabs', 'character-family-tab.js'),
        'utf8'
    );

    assert.match(source,
        /A complete Family snapshot for year '[\s\S]*?Current relationships were not substituted\./,
        'the tab must distinguish unavailable history from a missing character');
});

test('Overview tab explains when a historical relationship snapshot is unavailable', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'tabs', 'character-overview-tab.js'),
        'utf8'
    );

    assert.match(source,
        /A complete relationship snapshot for year '\+esc\(snapshotYear\)\+' is unavailable\. Current relationships were not substituted\./,
        'the tab must distinguish unavailable history from an unselected character');
});


test('Family model preserves unknown orphan status when a parent projection is unavailable', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'character', 'character-view-models.js'),
        'utf8'
    );

    const modelStart = source.indexOf('function buildFamilyModel(characterId, snapshotYear)');
    const modelEnd = source.indexOf('// LOCATION', modelStart);
    const model = source.slice(modelStart, modelEnd);

    assert.match(model, /var isOrphan = null;/,
        'orphan status starts unknown until a valid projection is available');
    assert.ok(model.includes("if (!historical || typeof historical.isDeceased !== 'boolean')"),
        'a missing parent projection must not be interpreted as a deceased parent');
    assert.ok(model.includes("throw new Error('Selected-year parent life state is unavailable.')"),
        'missing selected-year parent state must invalidate the orphan calculation');
    assert.ok(model.includes("isOrphan = typeof orphanResult === 'boolean' ? orphanResult : null;"),
        'null or malformed query results remain unknown instead of becoming false');
    assert.ok(model.includes("catch (e) { isOrphan = null; }"),
        'query failures must preserve unknown status');
});

test('Family tab labels unavailable orphan status instead of implying a negative result', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'tabs', 'character-family-tab.js'),
        'utf8'
    );

    assert.match(source, /model\.isOrphan === null[\s\S]*?Orphan status unavailable/,
        'the tab must distinguish unknown orphan status from a known non-orphan result');
});
