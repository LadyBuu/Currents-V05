'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadFamilyQueries(edges) {
    const byId = new Map(edges.map(edge => [edge.id, edge]));
    const window = {
        FamilyState: {
            getEdgeCopy: id => byId.has(id) ? JSON.parse(JSON.stringify(byId.get(id))) : null,
            idsForParent: id => edges.filter(edge => edge.parentId === id).map(edge => edge.id),
            idsForChild: id => edges.filter(edge => edge.childId === id).map(edge => edge.id)
        },
        FamilyRules: {
            PARENT_TYPE: { BIOLOGICAL: 'biological', LEGAL: 'legal', SOCIAL: 'social' },
            PARENT_ROLE: { FATHER: 'father', MOTHER: 'mother' },
            KINSHIP: { COUSIN: 'cousin', AUNT_UNCLE: 'aunt_uncle', NIECE_NEPHEW: 'niece_nephew' },
            deriveSiblingship: (a, b) => {
                const shared = a.biologicalParents.filter(id => b.biologicalParents.includes(id));
                return shared.length ? {
                    primaryType: shared.length > 1 ? 'full' : 'half-parent',
                    sharedBiologicalParents: shared,
                    sharedLegalParents: [],
                    sharedSocialParents: []
                } : null;
            },
            classifyKinship: () => null,
            isOrphan: facts => ({ valid: true, value: facts.livingBiologicalParents.length === 0 && facts.livingLegalParents.length === 0 })
        },
        CharacterState: { getAllCharacters: () => ['a', 'b', 'c', 'd'].map(id => ({ id })) }
    };
    const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'family-queries.js'), 'utf8');
    vm.runInNewContext(source, { window, console, module: { exports: {} }, Set, Object, Array, Math, isFinite });
    return window.FamilyQueries;
}

test('family edge projections resolve inclusive historical intervals without mutating canonical edges', () => {
    const edges = [
        { id: 'old', parentId: 'p', childId: 'c', parentType: 'biological', parentRole: 'mother', startYear: 1900, endYear: 1920, status: 'ended' },
        { id: 'future', parentId: 'p2', childId: 'c', parentType: 'biological', parentRole: 'father', startYear: 1922, endYear: null, status: 'ongoing' },
        { id: 'undated', parentId: 'p3', childId: 'c', parentType: 'legal', parentRole: 'parent', startYear: null, endYear: null, status: 'ongoing' }
    ];
    const queries = loadFamilyQueries(edges);
    assert.deepEqual(Array.from(queries.getParentsAtYear('c', 1919).map(e => e.id)), ['old', 'undated']);
    assert.deepEqual(Array.from(queries.getParentsAtYear('c', 1920).map(e => e.id)), ['old', 'undated']);
    assert.deepEqual(Array.from(queries.getParentsAtYear('c', 1921).map(e => e.id)), ['undated']);
    assert.deepEqual(Array.from(queries.getParentsAtYear('c', 1922).map(e => e.id)), ['future', 'undated']);
    assert.deepEqual(Array.from(queries.getChildrenAtYear('p', 1921)), []);
    assert.equal(edges[0].status, 'ended');
    assert.equal(edges[0].endYear, 1920);
});

test('historical sibling and ancestor queries use only parent edges active in the selected year', () => {
    const edges = [
        { id: 'a-parent', parentId: 'parent', childId: 'a', parentType: 'biological', parentRole: 'mother', startYear: 1900, endYear: 1915, status: 'ended' },
        { id: 'b-parent', parentId: 'parent', childId: 'b', parentType: 'biological', parentRole: 'mother', startYear: 1900, endYear: 1915, status: 'ended' },
        { id: 'c-parent', parentId: 'parent', childId: 'c', parentType: 'biological', parentRole: 'mother', startYear: 1916, endYear: null, status: 'ongoing' },
        { id: 'grand', parentId: 'grandparent', childId: 'parent', parentType: 'biological', parentRole: 'father', startYear: 1880, endYear: null, status: 'ongoing' }
    ];
    const queries = loadFamilyQueries(edges);
    assert.deepEqual(Array.from(queries.getSiblingsAtYear('a', 1915).map(s => s.siblingId)), ['b']);
    assert.deepEqual(Array.from(queries.getSiblingsAtYear('a', 1916)), []);
    assert.deepEqual(Array.from(queries.getGrandparentIdsAtYear('a', 1915)), ['grandparent']);
    assert.deepEqual(Array.from(queries.getGrandchildIdsAtYear('grandparent', 1915)), ['a', 'b']);
});

test('historical family queries reject invalid years and hide future end dates in projections', () => {
    const edges = [{ id: 'edge', parentId: 'p', childId: 'c', parentType: 'biological', parentRole: 'parent', startYear: 1900, endYear: 1930, status: 'ended' }];
    const queries = loadFamilyQueries(edges);
    assert.deepEqual(Array.from(queries.getParentsAtYear('c', 1920.5)), []);
    assert.deepEqual(Array.from(queries.getParentsAtYear('c', NaN)), []);
    const projected = queries.getParentsAtYear('c', 1920)[0];
    assert.equal(projected.status, 'ongoing');
    assert.equal(projected.isActive, true);
    assert.equal(projected.endYear, null);
    projected.endYear = 1901;
    assert.equal(edges[0].endYear, 1930);
});

test('historical orphan status uses parent life state in the selected year', () => {
    const edges = [
        { id: 'bio', parentId: 'parent', childId: 'child', parentType: 'biological', parentRole: 'mother', startYear: 1880, endYear: null, status: 'ongoing' }
    ];
    const queries = loadFamilyQueries(edges);
    const living = year => id => !(id === 'parent' && year >= 1920);
    assert.equal(queries.isOrphanAtYear('child', 1919, living(1919)), false);
    assert.equal(queries.isOrphanAtYear('child', 1920, living(1920)), true);
    assert.equal(queries.isOrphanAtYear('child', 1920.5, living(1920)), null);
});
