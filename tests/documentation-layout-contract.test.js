'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const docsRoot = path.join(root, 'docs');
const documentationExtensions = /\.(?:md|txt|rst|adoc)$/i;
const allowedRootDocumentation = new Set(['README.md']);

function walk(directory) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        if (entry.name === '.git' || entry.name === 'node_modules') return [];
        const absolute = path.join(directory, entry.name);
        return entry.isDirectory() ? walk(absolute) : [absolute];
    });
}

test('repository Markdown and text documentation is centralised under docs/, except the root README', () => {
    assert.ok(fs.statSync(docsRoot).isDirectory(), 'docs/ must exist');
    const misplaced = walk(root)
        .filter((file) => documentationExtensions.test(file))
        .filter((file) => !file.startsWith(docsRoot + path.sep))
        .filter((file) => !allowedRootDocumentation.has(path.relative(root, file).replace(/\\/g, '/')));

    assert.deepEqual(
        misplaced.map((file) => path.relative(root, file).replace(/\\/g, '/')),
        [],
        'documentation files must live under docs/; README.md is the sole root-level exception'
    );
});

test('every local Markdown link in docs/ resolves after centralisation', () => {
    const markdownFiles = walk(docsRoot).filter((file) => file.endsWith('.md'));
    const broken = [];

    for (const file of markdownFiles) {
        const source = fs.readFileSync(file, 'utf8');
        for (const match of source.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
            const rawTarget = match[1].trim().split(/\s+["']/)[0];
            if (!rawTarget || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(rawTarget) || rawTarget.startsWith('#')) {
                continue;
            }

            const target = decodeURIComponent(rawTarget.split('#')[0]);
            if (!target) continue;
            const resolved = path.resolve(path.dirname(file), target);
            if (!fs.existsSync(resolved)) {
                broken.push({
                    file: path.relative(root, file).replace(/\\/g, '/'),
                    target: rawTarget
                });
            }
        }
    }

    assert.deepEqual(broken, [], 'all local documentation links must resolve');
});

test('documentation index exposes the subsystem and operational reference structure', () => {
    const index = fs.readFileSync(path.join(docsRoot, 'README.md'), 'utf8');
    for (const expected of [
        'modules/settlement/README.md',
        'modules/education/README.md',
        'reference/load-order.txt',
        'reference/repository-structure.txt',
        'archive/quarantine/accessor-audit.txt'
    ]) {
        assert.ok(index.includes(expected), 'docs/README.md must include ' + expected);
    }
});
