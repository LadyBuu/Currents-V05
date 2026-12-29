'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const locationBootstrap = fs.readFileSync(
    path.join(root, 'js/tabs/location-manager-bootstrap.js'), 'utf8'
);

const managerPages = [
    'HouseholdManager.html',
    'CultureManager.html',
    'ReligionManager.html',
    'LocationManager.html',
    'SettlementManager.html',
    'EducationManager.html',
    'RoleManager.html',
    'DataManager.html'
];

test('priority manager pages reference only existing local JavaScript files', () => {
    for (const pageName of managerPages) {
        const html = fs.readFileSync(path.join(root, pageName), 'utf8');
        const sources = Array.from(
            html.matchAll(/<script\b[^>]*src\s*=\s*["']([^"']+)["']/gi),
            match => match[1]
        );

        for (const source of sources) {
            if (source.startsWith('http:') || source.startsWith('https:') || source.startsWith('//') || source.startsWith('data:')) continue;
            const localPath = decodeURIComponent(source.split(/[?#]/, 1)[0]);
            assert.ok(
                fs.existsSync(path.resolve(root, localPath)),
                pageName + ' references missing script: ' + source
            );
        }
    }
});


test('Location Manager keeps tab panes mounted when no location is selected', () => {
    assert.match(locationBootstrap, /if \(!_currentPlaceId\) \{\s*TabManager\.renderActive\(SCOPE\);/);
    assert.doesNotMatch(locationBootstrap, /panel\.innerHTML\s*=\s*'<div class="empty-state">Select a location/);
});

test('Location Manager mobile location-list toggle opens and closes the overlay', () => {
    const html = fs.readFileSync(path.join(root, 'LocationManager.html'), 'utf8');
    const shellCss = fs.readFileSync(path.join(root, 'css/manager-shell.css'), 'utf8');
    const pageCss = fs.readFileSync(path.join(root, 'css/location-manager.css'), 'utf8');
    assert.match(shellCss, /burger-menu/);
    assert.match(shellCss, /\.world-app > #locationsSidebar\s*\{[^}]*position:\s*fixed/s);
    assert.match(shellCss, /#locationsSidebar\.visible\s*\{[^}]*transform:\s*translateX\(0\)/s);
    assert.match(locationBootstrap, /menuToggle\.addEventListener\('click'/);
    assert.match(locationBootstrap, /overlay\.addEventListener\('click'/);
    assert.match(locationBootstrap, /toggle\.setAttribute\('aria-expanded'/);
    assert.match(pageCss, /\.world-app > \.main-panel\s*\{[^}]*width:\s*100%[^}]*flex:\s*1 1 100%/s);
});
