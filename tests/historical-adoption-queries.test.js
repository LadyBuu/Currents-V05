'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadQueries(records) {
    const byId = new Map(records.map(record => [record.id, record]));
    const state = {
        adoptionIdsForChild: childId => records.filter(r => r.childId === childId).map(r => r.id),
        adoptionIdsForAdopter: adopterId => records.filter(r => r.adopterId === adopterId).map(r => r.id),
        getAdoptionCopy: id => byId.has(id) ? JSON.parse(JSON.stringify(byId.get(id))) : null
    };
    const window = { ChildrenState: state, FamilyQueries: {} };
    const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'children-queries.js'), 'utf8');
    vm.runInNewContext(source, { window, console, module: { exports: {} }, Object, Array, Math, isFinite });
    return window.ChildrenQueries;
}

test('historical adoption queries resolve start and inclusive end years, not current status', () => {
    const records = [
        { id: 'ended', childId: 'c', adopterId: 'a', type: 'legal', year: 1910, endYear: 1920, status: 'ended' },
        { id: 'future', childId: 'c', adopterId: 'b', type: 'foster', year: 1922, endYear: null, status: 'active' },
        { id: 'ongoing', childId: 'c', adopterId: 'd', type: 'guardianship', year: 1915, endYear: null, status: 'active' }
    ];
    const queries = loadQueries(records);
    assert.deepEqual(Array.from(queries.getActiveAdoptionsForChildAtYear('c', 1919).map(r => r.id)), ['ended', 'ongoing']);
    assert.deepEqual(Array.from(queries.getActiveAdoptionsForChildAtYear('c', 1920).map(r => r.id)), ['ended', 'ongoing']);
    assert.deepEqual(Array.from(queries.getActiveAdoptionsForChildAtYear('c', 1921).map(r => r.id)), ['ongoing']);
    assert.deepEqual(Array.from(queries.getActiveAdoptionsForAdopterAtYear('b', 1921)), []);
    assert.deepEqual(Array.from(queries.getActiveAdoptionsForAdopterAtYear('b', 1922).map(r => r.id)), ['future']);
});

test('historical adoption queries mark undated legacy termination as unknown and preserve canonical records', () => {
    const records = [
        { id: 'legacy', childId: 'c', adopterId: 'a', type: 'legal', year: 1900, status: 'ended' },
        { id: 'dated', childId: 'c', adopterId: 'b', type: 'foster', year: 1910, endYear: 1930, status: 'ended' }
    ];
    const queries = loadQueries(records);
    const result = queries.getAdoptionsForChildAtYear('c', 1920);
    assert.equal(result[0].status, 'unknown');
    assert.equal(result[0].historicalStatusUnknown, true);
    assert.equal(result[1].status, 'active');
    assert.equal(result[1].endYear, null);
    result[1].status = 'ended';
    assert.equal(records[1].status, 'ended');
    assert.deepEqual(Array.from(queries.getAdoptionsForChildAtYear('c', 1920.5)), []);
});
