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
    assert.match(shellCss, /\.world-app\s*>\s*#locationsSidebar,[\s\S]*?position:\s*fixed/s);
    assert.match(shellCss, /#locationsSidebar\.visible,[\s\S]*?transform:\s*translateX\(0\)/s);
    assert.match(locationBootstrap, /menuToggle\.addEventListener\('click'/);
    assert.match(locationBootstrap, /overlay\.addEventListener\('click'/);
    assert.match(locationBootstrap, /toggle\.setAttribute\('aria-expanded'/);
    assert.match(pageCss, /\.world-app > \.main-panel\s*\{[^}]*width:\s*100%[^}]*flex:\s*1 1 100%/s);
});

test('standard manager mobile drawers use the shared shell positioning contract', () => {
    const shellCss = fs.readFileSync(path.join(root, 'css/manager-shell.css'), 'utf8');
    const shellJs = fs.readFileSync(path.join(root, 'js/core/manager-shell.js'), 'utf8');
    assert.match(shellJs, /function syncDrawerAccessibility/);
    assert.match(shellJs, /setAttribute\('aria-expanded'/);
    assert.match(shellCss, /\.app-layout\s*>\s*\.sidebar/);
    assert.match(shellCss, /\.app-layout\s*>\s*\.sidebar\.visible,[\s\S]*?transform:\s*translateX\(0\)/s);
    assert.match(shellCss, /\.world-app\s*>\s*#characterSidebar/);
    assert.match(shellCss, /prefers-reduced-motion:\s*reduce/);
    assert.match(shellCss, /html body \.sidebar-overlay\s*\{\s*display:\s*none/);
    assert.match(shellCss, /html body \.sidebar-overlay\.active\s*\{[^}]*display:\s*block[^}]*position:\s*fixed[^}]*inset:\s*0[^}]*z-index:\s*999/s);

    const familyTreeHtml = fs.readFileSync(path.join(root, 'FamilyTree.html'), 'utf8');
    assert.doesNotMatch(familyTreeHtml, /\.locations-sidebar\s*\{[^}]*position:\s*fixed/s,
        'Family Tree must not duplicate shared drawer positioning');
    const genericSidebarHtml = fs.readFileSync(path.join(root, 'GENERIC_sidebar.html'), 'utf8');
    assert.doesNotMatch(genericSidebarHtml, /\.locations-sidebar\s*\{[^}]*position:\s*fixed/s,
        'Generic sidebar template must not duplicate shared drawer positioning');

    const managerStylesheets = [
        'character-manager.css',
        'culture-manager.css',
        'education-manager.css',
        'household-manager.css',
        'religion-manager.css',
        'role-manager.css'
    ];

    for (const stylesheet of managerStylesheets) {
        const pageCss = fs.readFileSync(path.join(root, 'css', stylesheet), 'utf8');
        assert.doesNotMatch(
            pageCss,
            /\.sidebar\s*\{[^}]*position:\s*fixed/s,
            stylesheet + ' must not own shared mobile drawer positioning'
        );
        assert.doesNotMatch(
            pageCss,
            /\.sidebar\.visible\s*\{[^}]*transform:\s*translateX\(0\)/s,
            stylesheet + ' must not own the shared mobile drawer open state'
        );
    }

    const drawerStylesheets = [
        ...managerStylesheets,
        'government-manager.css',
        'settlement-manager.css',
        'location-manager.css'
    ];
    for (const stylesheet of drawerStylesheets) {
        const pageCss = fs.readFileSync(path.join(root, 'css', stylesheet), 'utf8');
        assert.doesNotMatch(pageCss, /\.sidebar-overlay\s*\{[^}]*display:\s*none/s,
            stylesheet + ' must not own shared drawer backdrop visibility');
        assert.doesNotMatch(pageCss, /\.sidebar-overlay\.active\s*\{[^}]*position:\s*fixed/s,
            stylesheet + ' must not own shared drawer backdrop positioning');
    }
});

