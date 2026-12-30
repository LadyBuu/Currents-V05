'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const KinGraph = require('../js/tree/kin-graph.js');
const FamilyLayout = require('../js/tree/family-layout.js');

// Two founding couples whose children marry, plus a second partner.
function world() {
    const people = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map((id, i) => ({ id, name: id, birthYear: i }));
    const child = (parentId, childId) => ({ parentId, childId });
    const couple = (participantA, participantB, status) => ({ type: 'committed', status: status || 'ongoing', participantA, participantB });
    return KinGraph.build({
        characters: people,
        parentChildEdges: [
            child('a', 'e'), child('b', 'e'), child('a', 'g'), child('b', 'g'),
            child('c', 'f'), child('d', 'f'), child('c', 'h'), child('d', 'h'),
            child('e', 'i'), child('f', 'i'), child('e', 'j'), child('g', 'j')
        ],
        relationships: [couple('a', 'b'), couple('c', 'd'), couple('e', 'f'), couple('e', 'g', 'ended')]
    });
}

function draw() {
    const g = world();
    return FamilyLayout.layout(g, [...g.people.keys()], g.links);
}

test('boxes never overlap and generations run downwards', () => {
    const { pos } = draw();
    const all = [...pos.values()];
    all.forEach((p, i) => all.slice(i + 1).forEach(q => {
        assert.ok(p.y !== q.y || Math.abs(p.x - q.x) >= FamilyLayout.NODE_W);
    }));
    assert.ok(pos.get('a').y < pos.get('e').y && pos.get('e').y < pos.get('i').y);
});

test('every line is right-angled', () => {
    draw().lines.forEach(line => line.points.slice(1).forEach((p, i) => {
        const q = line.points[i];
        assert.ok(p[0] === q[0] || p[1] === q[1]);
    }));
});

test('two families never share a stretch of horizontal bar', () => {
    const { lines, pos } = draw();
    const bars = [];
    lines.filter(l => l.type === 'child').forEach(line => {
        const key = line.links.map(l => l.a).sort().join('|');
        line.points.slice(1).forEach((p, i) => {
            const q = line.points[i];
            if (p[1] === q[1] && p[0] !== q[0] && ![...pos.values()].some(n => n.y === p[1])) {
                bars.push({ key: line.tone + ':' + key, tone: line.tone, y: p[1], from: Math.min(p[0], q[0]), to: Math.max(p[0], q[0]) });
            }
        });
    });
    bars.forEach(a => bars.forEach(b => {
        if (a.tone !== b.tone && a.y === b.y) assert.ok(a.to < b.from || b.to < a.from);
    }));
    assert.ok(bars.length > 0);
});

test('odd data with someone partnered to an ancestor still lays out', () => {
    const g = KinGraph.build({
        characters: [{ id: 'p', name: 'p' }, { id: 'c', name: 'c' }],
        parentChildEdges: [{ parentId: 'p', childId: 'c' }],
        relationships: [{ type: 'committed', status: 'ongoing', participantA: 'p', participantB: 'c' }]
    });
    assert.equal(FamilyLayout.layout(g, ['p', 'c'], g.links).pos.size, 2);
});
