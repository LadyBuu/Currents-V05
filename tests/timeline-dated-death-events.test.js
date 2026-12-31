'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function collect(characters, includeResurrections) {
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js', 'events', 'timeline-core.js'),
        'utf8'
    );
    const window = {
        masterData: {
            data: {
                characters,
                relationships: [],
                apprenticeships: [],
                adoptions: [],
                surrogacies: [],
                disasters: [],
                householdEvents: [],
                places: []
            }
        }
    };
    vm.runInNewContext(source, { window, console, Math, Date });
    return window.collectAllTimelineEvents().filter(event => event.type === 'death' ||
        (includeResurrections === true && event.type === 'resurrection'));
}

test('timeline retains dated death facts after a character resurrects', () => {
    const deaths = collect([{
        id: 'c1',
        name: 'Ada',
        surname: 'Example',
        isDeceased: false,
        lifeEvents: [
            { type: 'death', year: 1920, deathCause: 'illness' },
            { type: 'resurrection', year: 1925 }
        ]
    }]);

    assert.equal(deaths.length, 1);
    assert.equal(deaths[0].year, 1920);
    assert.equal(deaths[0].description, 'Cause: illness');
    assert.equal(deaths[0].characterId, 'c1');
});

test('timeline includes every dated death across multiple life cycles', () => {
    const deaths = collect([{
        id: 'c1',
        name: 'Ada',
        isDeceased: true,
        deathYear: 1930,
        deathCause: 'accident',
        lifeEvents: [
            { type: 'death', year: 1920, deathCause: 'illness' },
            { type: 'resurrection', year: 1925 },
            { type: 'death', year: 1930, deathCause: 'accident' }
        ]
    }]);

    assert.equal(deaths.length, 2);
    assert.equal(deaths[0].year, 1920);
    assert.equal(deaths[0].description, 'Cause: illness');
    assert.equal(deaths[1].year, 1930);
    assert.equal(deaths[1].description, 'Cause: accident');
    assert.equal(deaths[1].id, 'death_c1');
});

test('timeline preserves legacy death summaries without duplicating matching dated facts', () => {
    const deaths = collect([
        {
            id: 'legacy',
            name: 'Legacy',
            isDeceased: true,
            deathYear: 1910,
            deathCause: 'natural'
        },
        {
            id: 'dated',
            name: 'Dated',
            isDeceased: true,
            deathYear: 1920,
            deathCause: 'illness',
            lifeEvents: [{ type: 'death', year: 1920, deathCause: 'illness' }]
        }
    ]);

    assert.equal(deaths.length, 2);
    assert.equal(deaths[0].id, 'death_legacy');
    assert.equal(deaths[1].id, 'death_dated');
});


test('timeline shows resurrection between multiple dated deaths', () => {
    const events = collect([{
        id: 'c1',
        name: 'Ada',
        isDeceased: true,
        deathYear: 1930,
        lifeEvents: [
            { type: 'death', year: 1920, deathCause: 'illness' },
            { type: 'resurrection', year: 1925 },
            { type: 'death', year: 1930, deathCause: 'accident' }
        ]
    }], true);

    assert.equal(events.length, 3);
    assert.equal(events[0].type, 'death');
    assert.equal(events[0].year, 1920);
    assert.equal(events[1].type, 'resurrection');
    assert.equal(events[1].year, 1925);
    assert.match(events[1].title, /was resurrected/);
    assert.equal(events[2].type, 'death');
    assert.equal(events[2].year, 1930);
});
