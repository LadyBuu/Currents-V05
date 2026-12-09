'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const packageLock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const workflow = fs.readFileSync(
    path.join(root, '.github/workflows/regression-tests.yml'), 'utf8'
);
const nodeVersion = fs.readFileSync(path.join(root, '.nvmrc'), 'utf8').trim();

test('regression toolchain uses exact Node and Playwright versions', () => {
    const playwrightVersion = packageJson.devDependencies.playwright;
    assert.match(playwrightVersion, /^\d+\.\d+\.\d+$/,
        'Playwright must be pinned to an exact version');
    assert.equal(packageLock.packages['node_modules/playwright'].version, playwrightVersion);
    assert.equal(
        packageLock.packages['node_modules/playwright-core'].version,
        playwrightVersion,
        'Playwright Core must match the Playwright wrapper version'
    );
    assert.equal(nodeVersion, packageJson.engines.node);
    assert.match(nodeVersion, /^20\.\d+\.\d+$/,
        'the regression toolchain must stay on the supported Node 20 line');
});

test('CI installs only from the committed lockfile and uses the pinned browser package', () => {
    assert.match(workflow, /node-version-file: \.nvmrc/);
    assert.match(workflow, /npm ci/);
    assert.match(workflow, /npx playwright install --with-deps chromium/);
    assert.match(workflow, /npm run test:browser/);
    assert.doesNotMatch(workflow, /npm init -y|npm install --no-save playwright/,
        'CI must not resolve an unpinned latest Playwright release');
});
