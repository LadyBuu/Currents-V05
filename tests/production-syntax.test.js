'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const PRODUCTION_ROOTS = ['js'];
const IGNORED_DIRS = new Set(['node_modules', '.git', 'vendor']);
const IGNORED_FILES = new Set();

function collectJavaScriptFiles(directory, files) {
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            if (!IGNORED_DIRS.has(entry.name)) {
                collectJavaScriptFiles(path.join(directory, entry.name), files);
            }
            continue;
        }
        if (entry.isFile() && entry.name.endsWith('.js')
            && !IGNORED_FILES.has(entry.name)) {
            files.push(path.join(directory, entry.name));
        }
    }
}

test('all production JavaScript under js/ parses successfully', () => {
    const files = [];
    for (const relativeRoot of PRODUCTION_ROOTS) {
        collectJavaScriptFiles(path.join(ROOT, relativeRoot), files);
    }

    assert.ok(files.length > 0, 'expected to discover production JavaScript files');

    const failures = [];
    for (const file of files.sort()) {
        const source = fs.readFileSync(file, 'utf8');
        try {
            new vm.Script(source, { filename: path.relative(ROOT, file) });
        } catch (error) {
            failures.push(path.relative(ROOT, file) + ': ' + error.message);
        }
    }

    assert.deepEqual(
        failures,
        [],
        'production JavaScript syntax errors:\n' + failures.join('\n')
    );
});
