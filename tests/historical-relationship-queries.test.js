'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadQueries(records) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'relationships', 'relationship-queries.js'), 'utf8');
    const byId = new Map(records.map(record => [record.id, record]));
    const window = {
        RelationshipState: {
            idsForCharacter: id => records.filter(record => record.participantA === id || record.participantB === id).map(record => record.id),
            getRecordCopy: id => byId.has(id) ? JSON.parse(JSON.stringify(byId.get(id))) : null,
            hasId: id => byId.has(id),
            idsForPair: (a, b) => records.filter(record => [record.participantA, record.participantB].includes(a) && [record.participantA, record.participantB].includes(b)).map(record => record.id),
            idsForType: type => records.filter(record => record.type === type).map(record => record.id),
            all: () => JSON.parse(JSON.stringify(records)),
            allIds: () => records.map(record => record.id)
        },
        RELATIONSHIP_STATUS: { ONGOING: 'ongoing' },
        RELATIONSHIP_TYPES: {}
    };
    const context = { window, console, module: { exports: {} } };
    vm.runInNewContext(source, context, { filename: 'relationship-queries.js' });
    return window.RelationshipQueries;
}

test('historical relationship queries use dated intervals rather than present-day status', () => {
    const records = [
        { id: 'ended', participantA: 'a', participantB: 'b', startYear: 1910, endYear: 1920, status: 'ended' },
        { id: 'future', participantA: 'a', participantB: 'c', startYear: 1922, endYear: null, status: 'ongoing' },
        { id: 'open', participantA: 'a', participantB: 'd', startYear: null, endYear: null, status: 'ongoing' }
    ];
    const queries = loadQueries(records);
    assert.deepEqual(Array.from(queries.getActiveForCharacterAtYear('a', 1919).map(r => r.id)), ['ended', 'open']);
    assert.deepEqual(Array.from(queries.getActiveForCharacterAtYear('a', 1920).map(r => r.id)), ['ended', 'open']);
    assert.deepEqual(Array.from(queries.getActiveForCharacterAtYear('a', 1921).map(r => r.id)), ['open']);
    assert.deepEqual(Array.from(queries.getActiveForCharacterAtYear('a', 1922).map(r => r.id)), ['future', 'open']);
    assert.deepEqual(Array.from(queries.getBetweenAtYear('a', 'b', 1919).map(r => r.id)), ['ended']);
    assert.deepEqual(Array.from(queries.getBetweenAtYear('a', 'b', 1921).map(r => r.id)), []);
    assert.deepEqual(Array.from(queries.getAllAtYear(1919).map(r => r.id)), ['ended', 'open']);
});

test('historical relationship queries reject invalid years and return defensive records', () => {
    const records = [{ id: 'r1', participantA: 'a', participantB: 'b', startYear: 1900, endYear: null }];
    const queries = loadQueries(records);
    assert.deepEqual(Array.from(queries.getForCharacterAtYear('a', 1920.5)), []);
    assert.deepEqual(Array.from(queries.getAllAtYear(1920.5)), []);
    const result = queries.getForCharacterAtYear('a', 1920);
    result[0].endYear = 1900;
    assert.equal(records[0].endYear, null);
});
