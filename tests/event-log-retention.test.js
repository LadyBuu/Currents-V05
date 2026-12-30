'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

function loadLogger(data) {
    const window = {
        masterData: { data },
        getCurrentYear: () => 77,
        generateId: (() => { let next = 0; return () => 'event-' + (++next); })(),
        markDataDirty() {}
    };
    const context = { window, console, Date, Math, Number, String, Array, Object };
    const source = fs.readFileSync(path.join(__dirname, '../js/events/eventLogger.js'), 'utf8');
    vm.runInNewContext(source, context, { filename: 'eventLogger.js' });
    return window.logEvent;
}

test('EventLog retains the newest 5000 entries and discards oldest entries first', () => {
    const eventLog = Array.from({ length: 5000 }, (_, index) => ({
        id: 'existing-' + index,
        year: index,
        category: 'history',
        type: 'legacy',
        message: 'Existing event ' + index,
        subjects: [],
        subjectNames: [],
        locationName: null,
        timestamp: index
    }));
    const logEvent = loadLogger({ currentYear: 77, eventLog });
    const created = logEvent('history', 'test', 'Newest event', [], null);
    assert.equal(eventLog.length, 5000);
    assert.equal(eventLog[0].id, 'existing-1');
    assert.equal(eventLog[eventLog.length - 1].id, created.id);
    assert.equal(created.year, 77);
});

test('EventLog does not trim at or below its retention limit', () => {
    const eventLog = [{ id: 'only-event' }];
    loadLogger({ currentYear: 77, eventLog })('history', 'test', 'Another event', [], null);
    assert.equal(eventLog.length, 2);
    assert.equal(eventLog[0].id, 'only-event');
});

test('EventLog replaces a malformed non-array legacy container before writing', () => {
    const data = { currentYear: 77, eventLog: { old: true } };
    const created = loadLogger(data)('history', 'migration', 'Recovered log', [], null);
    assert.equal(Array.isArray(data.eventLog), true);
    assert.equal(data.eventLog.length, 1);
    assert.equal(data.eventLog[0].id, created.id);
    assert.equal(data.eventLog[0].message, 'Recovered log');
});
