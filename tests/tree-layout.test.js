'use strict';
const test = require('node:test');
const assert = require('node:assert');
const KinGraph = require('../js/tree/kin-graph.js');
const TreeLayout = require('../js/tree/tree-layout.js');

test('parents sit above children, couples level, friends nearby, no overlaps', () => {
    const ids = ['gran', 'gramps', 'mum', 'uncle', 'dad', 'kid', 'pal'];
    const parent = (parentId, childId) => ({ parentId, childId, status: 'ongoing' });
    const rel = (type, participantA, participantB) => ({ type, participantA, participantB, status: 'ongoing' });
    const g = KinGraph.build({
        characters: ids.map((id) => ({ id, name: id })),
        parentChildEdges: [parent('gran', 'mum'), parent('gramps', 'mum'), parent('gran', 'uncle'),
            parent('gramps', 'uncle'), parent('mum', 'kid'), parent('dad', 'kid')],
        relationships: [rel('committed', 'mum', 'dad'), rel('committed', 'gran', 'gramps'), rel('friendship', 'uncle', 'pal')]
    });
    const { pos } = TreeLayout.layout(g, ids, g.links);
    const y = (id) => pos.get(id).y;
    assert.ok(y('gran') < y('mum') && y('mum') < y('kid'));
    assert.equal(y('mum'), y('dad'));
    assert.equal(y('gran'), y('gramps'));
    assert.equal(y('pal'), y('uncle'));
    assert.ok(Math.abs(pos.get('pal').x - pos.get('uncle').x) <= TreeLayout.COL * 2);
    ids.forEach((a) => ids.forEach((b) => {
        if (a < b && y(a) === y(b)) assert.ok(Math.abs(pos.get(a).x - pos.get(b).x) >= TreeLayout.COL - 1, a + ' overlaps ' + b);
    }));
});
