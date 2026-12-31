'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const page = fs.readFileSync(path.join(__dirname, '..', 'Diagnostics.html'), 'utf8');

// Without these, importing a backup fails on the page that offers wipes.
test('Diagnostics loads what importing a backup needs', () => {
    ['constants/constants', 'constants/character-constants', 'validation'].forEach(name => {
        assert.ok(page.includes('src="js/core/' + name + '.js"'), name);
    });
});
