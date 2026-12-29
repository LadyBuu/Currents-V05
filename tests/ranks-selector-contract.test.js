'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const modals = fs.readFileSync(path.join(root, 'js/ranks/modals-rank.js'), 'utf8');
const manager = fs.readFileSync(path.join(root, 'js/tabs/rank-manager-tab.js'), 'utf8');
const dataManager = fs.readFileSync(path.join(root, 'DataManager.html'), 'utf8');
const readme = fs.readFileSync(path.join(root, 'docs/modules/ranks/README.md'), 'utf8');

test('rank assignment delegates character browsing to the shared selector', () => {
    const start = modals.indexOf('function openAssignRankModal(options)');
    const end = modals.indexOf('// 7. RANK DETAILS MODAL', start);
    assert.ok(start >= 0 && end > start, 'assignment modal exists');
    const assignmentModal = modals.slice(start, end);
    assert.match(assignmentModal, /window\.openCharacterSelector\(\{/);
    assert.match(assignmentModal, /allowedIds:\s*allowed/);
    assert.match(assignmentModal, /excludeCurrentRank|eligibleIds/);
    assert.doesNotMatch(assignmentModal, /assignRankList|assign-rank-row|assignRankSearch|assignRankGender/);
});

test('bulk rank assignment still supports adding and removing multiple characters', () => {
    const start = modals.indexOf('function openAssignRankModal(options)');
    const end = modals.indexOf('// 7. RANK DETAILS MODAL', start);
    const assignmentModal = modals.slice(start, end);
    assert.match(assignmentModal, /mode === 'bulk'/);
    assert.match(assignmentModal, /selectedCharacterIds\.push/);
    assert.match(assignmentModal, /data-remove-character/);
    assert.match(assignmentModal, /RC\.bulkAssignRank/);
});

test('Data Manager loads the shared character selector before rank modals', () => {
    assert.ok(dataManager.indexOf('js/selectors/modals-char-selector.js') < dataManager.indexOf('js/ranks/modals-rank.js'));
});

test('Rank Manager tab continues to use canonical rank commands and persistence', () => {
    assert.match(manager, /RC\.persist\(\)/);
    const executableManager = manager
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(executableManager, /saveMasterData\s*\(/);
});

test('rank README documents ownership, JSON editing and selector conventions', () => {
    assert.match(readme, /masterData\.data\.ranks/);
    assert.match(readme, /rankAssignments/);
    assert.match(readme, /openCharacterSelector/);
    assert.match(readme, /cascading parent-to-child location dropdown/);
    assert.match(readme, /Rank\.State\.validateIntegrity/);
});
