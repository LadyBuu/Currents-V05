'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

function loadFamilyCommands(edges) {
    const source = fs.readFileSync(
        path.join(__dirname, '../js/character/family-commands.js'),
        'utf8'
    );
    let updates = 0;
    let commits = 0;
    const window = {
        FamilyState: {
            _update() { updates++; throw new Error('Death must not mutate family edges'); },
            snapshot() { return edges.map(edge => ({ ...edge })); }
        },
        FamilyRules: {
            PARENT_TYPE: { BIOLOGICAL: 'biological', LEGAL: 'legal', SOCIAL: 'social' },
            PARENT_ROLE: { FATHER: 'father', MOTHER: 'mother', OTHER: 'other' }
        },
        FamilyQueries: {
            getEdgesForParent(id) { return edges.filter(edge => edge.parentId === id); },
            getEdgesForChild(id) { return edges.filter(edge => edge.childId === id); }
        },
        CharacterState: {
            hasCharacter() { return true; },
            getCharacter() { return { birthYear: 1 }; }
        },
        generateId() { return 'generated-id'; },
        getCurrentYear() { return 100; },
        masterData: { data: {} },
        markDataDirty() { commits++; }
    };
    const context = {
        window,
        module: { exports: {} },
        Date,
        Object,
        Array,
        Set,
        CustomEvent: function CustomEvent() {}
    };
    vm.runInNewContext(source, context, { filename: 'family-commands.js' });
    return {
        commands: window.FamilyCommands,
        get updates() { return updates; },
        get commits() { return commits; }
    };
}

test('death preserves parent and child edges without ending or rewriting them', () => {
    const edges = [
        { id: 'parent-edge', parentId: 'deceased-parent', childId: 'child-1', status: 'ongoing', parentType: 'biological' },
        { id: 'child-edge', parentId: 'parent-1', childId: 'deceased-child', status: 'ongoing', parentType: 'biological' },
        { id: 'adoption-edge', parentId: 'deceased-parent', childId: 'adopted-child', status: 'ongoing', parentType: 'legal' }
    ];
    const before = edges.map(edge => ({ ...edge }));
    const harness = loadFamilyCommands(edges);

    const asParent = harness.commands.handleCharacterDeath('deceased-parent', 100);
    const asChild = harness.commands.handleCharacterDeath('deceased-child', 100);

    assert.equal(asParent.success, true);
    assert.equal(asParent.preservedCount, 2);
    assert.equal(asChild.success, true);
    assert.equal(asChild.preservedCount, 1);
    assert.deepEqual(edges, before);
    assert.equal(harness.updates, 0);
    assert.equal(harness.commits, 0);
});
