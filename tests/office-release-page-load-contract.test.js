'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

test('every page loading character mortality or deletion also loads government office release', () => {
    const pages = fs.readdirSync(root).filter(name => name.endsWith('.html'));
    const checked = [];
    for (const pageName of pages) {
        const html = fs.readFileSync(path.join(root, pageName), 'utf8');
        const scripts = Array.from(
            html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi),
            match => decodeURIComponent(match[1].split(/[?#]/, 1)[0])
        );
        const usesLifecycle = scripts.some(src =>
            /js\/character\/(?:mortality-rules|character-lifecycle|character-deletion-commands)\.js$/.test(src)
        );
        if (!usesLifecycle) continue;

        const officeReleaseIndex = scripts.indexOf('js/government/government-office-release.js');
        assert.notEqual(
            officeReleaseIndex,
            -1,
            pageName + ' loads character mortality/deletion but omits GovernmentOfficeRelease.'
        );

        const deletionIndex = scripts.indexOf('js/character/character-deletion-commands.js');
        if (deletionIndex !== -1) {
            assert.ok(
                officeReleaseIndex < deletionIndex,
                pageName + ' must load GovernmentOfficeRelease before character deletion commands.'
            );
        }
        checked.push(pageName);
    }

    assert.ok(checked.length > 0, 'expected at least one lifecycle-enabled page');
});
