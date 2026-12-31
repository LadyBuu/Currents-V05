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

// Anchor-triggered downloads do not expose a reliable completion callback.
// Keep the status text honest and give the browser time to consume the blob URL.
test('Diagnostics reports a backup download request without claiming completion', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'diagnostics', 'data-wipe.js'), 'utf8');
    assert.match(source, /Backup download requested\\. Check your browser downloads to confirm it was saved\\./);
    assert.doesNotMatch(source, /Backup downloaded/);
    assert.match(source, /setTimeout\\(function \\(\\) \\{ URL\\.revokeObjectURL\\(url\\); \\}, 1000\\)/);
});
