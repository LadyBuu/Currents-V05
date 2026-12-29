'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const commands = fs.readFileSync(
    path.join(root, 'js/education/education-commands.js'), 'utf8'
);
const skillsTab = fs.readFileSync(
    path.join(root, 'js/tabs/character-skills-tab.js'), 'utf8'
);

test('withdrawal writes a character education-history entry and rolls back on failure', () => {
    assert.match(commands, /withdrawalHistoryEntry\s*=\s*\{/);
    assert.match(commands, /withdrawalYear:\s*withdrawalYear/);
    assert.match(commands, /withdrawnReason:\s*withdrawalReason/);
    assert.match(commands, /_cc\('appendEducationHistory'\)/);
    assert.match(commands, /Failed to record withdrawal on the character history/);
    assert.match(skillsTab, /Withdrew/);
    assert.match(skillsTab, /e\.withdrawnReason/);
});

test('graduation literacy is based on completed institutions, adds 15 points each, and caps at 100', () => {
    assert.match(commands, /entry\.graduated === true/);
    assert.match(commands, /completedSchools\s*\*\s*15/);
    assert.match(commands, /Math\.min\(100,\s*completedSchools\s*\*\s*15\)/);
    assert.match(commands, /Math\.max\(currentLiteracy,\s*literacyTarget\)/);
    assert.match(commands, /nextLiteracy\s*>=\s*30/);
    assert.match(commands, /_cc\('setLiterate'\)/);
});
