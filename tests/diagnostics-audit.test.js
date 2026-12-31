'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'diagnostics', 'data-audit.js'), 'utf8');

function audit(data) {
    const root = { innerHTML: '', addEventListener() {}, querySelectorAll() { return []; } };
    const status = { textContent: '' };
    const document = { getElementById(id) { return id === 'auditGroups' ? root : status; } };
    const window = {
        masterData: { data },
        DataIntegrity: { audit() { return { issues: [], summary: { total: 0 } }; } },
        addEventListener() {}
    };
    vm.runInNewContext(source, { window, document, console });
    return root.innerHTML;
}

function countFor(html, id) {
    const escaped = id.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&');
    const match = html.match(new RegExp('data-audit-check="' + escaped + '"[^>]*>[\\s\\S]*?<span class="audit-group-count">(\\d+)</span>'));
    assert.ok(match, 'missing audit group ' + id);
    return Number(match[1]);
}

test('Diagnostics counts a parent edge that overlaps the selected historical year', () => {
    const html = audit({
        currentYear: 1915,
        characters: [{ id: 'child', birthYear: 1900 }],
        parentChildEdges: [{ childId: 'child', parentId: 'parent', startYear: 1910, endYear: 1920 }],
        places: []
    });
    assert.equal(countFor(html, 'no-parents'), 0);
});

test('Diagnostics does not count a parent edge that starts after the selected year', () => {
    const html = audit({
        currentYear: 1915,
        characters: [{ id: 'child', birthYear: 1900 }],
        parentChildEdges: [{ childId: 'child', parentId: 'parent', startYear: 1920 }],
        places: []
    });
    assert.equal(countFor(html, 'no-parents'), 1);
});

test('Diagnostics evaluates Government leader assignments at the selected year', () => {
    const active = audit({
        currentYear: 1915,
        characters: [],
        places: [{ id: 'place', governmentTypeId: 'gov', leaderAssignments: [{ startYear: 1910, endYear: 1920 }] }]
    });
    const future = audit({
        currentYear: 1915,
        characters: [],
        places: [{ id: 'place', governmentTypeId: 'gov', leaderAssignments: [{ startYear: 1920 }] }]
    });
    assert.equal(countFor(active, 'no-government-leader'), 0);
    assert.equal(countFor(future, 'no-government-leader'), 1);
});
