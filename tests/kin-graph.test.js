'use strict';
const test = require('node:test');
const assert = require('node:assert');
const KinGraph = require('../js/tree/kin-graph.js');

function person(id, gender) { return { id, name: id, gender }; }
function parent(parentId, childId, parentType) {
    return { parentId, childId, parentType: parentType || 'biological', status: 'ongoing' };
}
function link(type, a, b, extra) {
    return Object.assign({ type, participantA: a, participantB: b, status: 'ongoing', attributes: [] }, extra);
}

const married = { attributes: ['married'] };
const g = KinGraph.build({
    characters: [
        person('Gran', 'female'), person('Gramps', 'male'), person('Mum', 'female'), person('Dad', 'male'),
        person('Aunt', 'female'), person('Unc', 'male'), person('Me', 'male'), person('Sis', 'female'),
        person('Cuz', 'female'), person('Wife', 'female'), person('WifeDad', 'male'), person('Pal', 'female'),
        person('PalMum', 'female'), person('Loner', 'unknown')
    ],
    parentChildEdges: [
        parent('Gran', 'Mum'), parent('Gramps', 'Mum'), parent('Gran', 'Aunt'), parent('Gramps', 'Aunt'),
        parent('Mum', 'Me'), parent('Dad', 'Me'), parent('Mum', 'Sis'), parent('Aunt', 'Cuz'),
        parent('WifeDad', 'Wife'), parent('PalMum', 'Pal')
    ],
    relationships: [
        link('committed', 'Aunt', 'Unc', married), link('committed', 'Me', 'Wife', married),
        link('friendship', 'Sis', 'Pal')
    ]
});
const facts = (a, b) => KinGraph.relate(g, a, b).facts;

test('blood relationships are named from the first person', () => {
    assert.deepEqual(facts('Mum', 'Me'), ["Mum is Me's mother"]);
    assert.deepEqual(facts('Me', 'Gran'), ["Me is Gran's grandson"]);
    assert.deepEqual(facts('Aunt', 'Me'), ["Aunt is Me's aunt"]);
    assert.deepEqual(facts('Me', 'Cuz'), ["Me is Cuz's first cousin"]);
    assert.deepEqual(facts('Me', 'Sis'), ["Me is Sis's brother"]);
});

test('marriage makes in-laws', () => {
    assert.deepEqual(facts('Wife', 'Mum'), ["Wife is Mum's daughter-in-law"]);
    assert.deepEqual(facts('WifeDad', 'Me'), ["WifeDad is Me's father-in-law"]);
    assert.deepEqual(facts('Unc', 'Me'), ["Unc is Me's uncle by marriage"]);
    assert.deepEqual(facts('Wife', 'Sis'), ["Wife is Sis's sister-in-law"]);
});

test('unrelated people get a chain, strangers get nothing', () => {
    const r = KinGraph.relate(g, 'Me', 'PalMum');
    assert.deepEqual(r.facts, []);
    assert.deepEqual(r.chain, ["Me is Sis's brother", "Sis is Pal's friend", "Pal is PalMum's daughter"]);
    assert.ok(r.ids.includes('Sis'));
    assert.equal(KinGraph.relate(g, 'Me', 'Loner').connected, false);
});

test('adoption and half-siblings are labelled', () => {
    const h = KinGraph.build({
        characters: ['M', 'D', 'E', 'X', 'Y', 'Z'].map((id) => person(id, 'female')),
        parentChildEdges: [parent('M', 'X'), parent('D', 'X'), parent('M', 'Y'), parent('E', 'Y'), parent('M', 'Z', 'legal')]
    });
    assert.deepEqual(KinGraph.relate(h, 'X', 'Y').facts, ["X is Y's half-sister"]);
    assert.deepEqual(KinGraph.relate(h, 'M', 'Z').facts, ["M is Z's adoptive mother"]);
});
