'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '../..');
const FIXTURE = '<!doctype html><html><head><meta charset="utf-8"></head><body>' +
    '<script src="/js/core/world-store.js"></script></body></html>';

async function startServer() {
    const server = http.createServer((request, response) => {
        const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
        if (pathname === '/' || pathname === '/fixture.html') {
            response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
            response.end(FIXTURE);
            return;
        }

        const filePath = path.resolve(ROOT, '.' + pathname);
        if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
            response.writeHead(403);
            response.end('Forbidden');
            return;
        }

        fs.readFile(filePath, (error, bytes) => {
            if (error) {
                response.writeHead(404);
                response.end('Not found');
                return;
            }
            const extension = path.extname(filePath).toLowerCase();
            const contentType = extension === '.js'
                ? 'text/javascript; charset=utf-8'
                : extension === '.css'
                    ? 'text/css; charset=utf-8'
                    : extension === '.html'
                        ? 'text/html; charset=utf-8'
                        : 'application/octet-stream';
            response.writeHead(200, { 'content-type': contentType });
            response.end(bytes);
        });
    });

    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });

    return {
        server,
        url: 'http://127.0.0.1:' + server.address().port + '/'
    };
}

test('IndexedDB recovery fails closed instead of booting an empty world', async () => {
    const { server, url } = await startServer();
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();

    try {
        await page.goto(url + 'fixture.html');
        await page.evaluate(() => {
            localStorage.setItem('world_revision', 'previously-migrated-world');
            localStorage.removeItem('stillwaters_master');
            localStorage.removeItem('stillwaters_master_backup');
        });

        await page.goto(url + 'CharacterManager.html');
        await page.waitForFunction(() => Array.from(document.querySelectorAll('[role="alert"]'))
            .some(element => (element.textContent || '').includes('The saved world could not be opened')));

        const state = await page.evaluate(() => ({
            hasMasterData: !!window.masterData,
            worldReady: window.worldReady === true,
            revision: localStorage.getItem('world_revision')
        }));

        assert.equal(state.hasMasterData, false,
            'missing migrated storage must not be interpreted as a first-run empty world');
        assert.equal(state.worldReady, false);
        assert.equal(state.revision, 'previously-migrated-world');
    } finally {
        await context.close();
        await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
});

test('declining a stale IndexedDB backup leaves it untouched and rejects boot preparation', async () => {
    const { server, url } = await startServer();
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();

    try {
        await page.goto(url + 'fixture.html');
        const result = await page.evaluate(async () => {
            const backup = '{"saved":"older-world"}';
            localStorage.setItem('world_revision', 'previously-migrated-world');
            localStorage.setItem('stillwaters_master_backup', backup);
            window.confirm = () => false;

            try {
                await window.WorldStore.prepare();
                return { resolved: true, backup: localStorage.getItem('stillwaters_master_backup') };
            } catch (error) {
                return {
                    resolved: false,
                    message: error.message,
                    backup: localStorage.getItem('stillwaters_master_backup'),
                    active: window.WorldStore.active()
                };
            }
        });

        assert.equal(result.resolved, false);
        assert.match(result.message, /Backup restoration was declined/);
        assert.equal(result.backup, '{"saved":"older-world"}');
        assert.equal(result.active, false);
    } finally {
        await page.close();
        await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
});

test('confirming IndexedDB backup restoration restores the saved payload', async () => {
    const { server, url } = await startServer();
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();

    try {
        await page.goto(url + 'fixture.html');
        const result = await page.evaluate(async () => {
            const backup = '{"saved":"older-world"}';
            localStorage.setItem('world_revision', 'previously-migrated-world');
            localStorage.setItem('stillwaters_master_backup', backup);
            window.confirm = () => true;

            await window.WorldStore.prepare();
            return {
                active: window.WorldStore.active(),
                payload: window.WorldStore.getItem(),
                backup: localStorage.getItem('stillwaters_master_backup'),
                revision: localStorage.getItem('world_revision')
            };
        });

        assert.equal(result.active, true);
        assert.equal(result.payload, '{"saved":"older-world"}');
        assert.equal(result.backup, '{"saved":"older-world"}');
        assert.notEqual(result.revision, 'previously-migrated-world');
    } finally {
        await page.close();
        await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
});
