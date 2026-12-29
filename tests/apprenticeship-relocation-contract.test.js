'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const source = fs.readFileSync(
    path.join(__dirname, '..', 'js/apprenticeship/modals-apprenticeship.js'),
    'utf8'
);

test('apprenticeship creation offers relocation when master and candidate have different known locations', () => {
    assert.match(source, /var locationsDiffer = !!masterLocationId && !!candidateLocationId &&\s*masterLocationId !== candidateLocationId/);
    assert.match(source, /id="appRelocation"/);
    assert.match(source, /Move apprentice to /);
    assert.match(source, /Move master to /);
    assert.match(source, /No relocation/);
});

test('apprenticeship relocation records and persists the selected character move', () => {
    assert.match(source, /locationCommands\.recordMove\(movingCharacter\.id, destinationId/);
    assert.match(source, /locationCommands\.persist\(\)/);
    assert.match(source, /Relocated for apprenticeship/);
    assert.match(source, /Apprenticeship created, but relocation failed/);
});
