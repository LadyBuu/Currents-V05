'use strict';

require('./helpers/world-ready');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '../..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

let server, browser, base;

test.before(async () => {
    server = http.createServer((req, res) => {
        const file = path.join(root, decodeURIComponent(req.url.split('?')[0]));
        fs.readFile(file, (error, body) => {
            if (error) { res.statusCode = 404; return res.end(); }
            res.setHeader('content-type', types[path.extname(file)] || 'text/plain');
            res.end(body);
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}/`;
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
});

test.after(async () => {
    await browser?.close();
    server?.close();
});

test('holders of an excluded role are never matched automatically', async () => {
    const context = await browser.newContext();
    await context.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + 'Matchmaker.html');
    await page.evaluate(() => {
        const data = window.masterData.data;
        data.currentYear = 30;
        data.roles = [
            { id: 'role_monk', name: 'Monk', excludeFromMatchmaking: true },
            { id: 'role_cook', name: 'Cook' }
        ];
        const person = (id, gender, roles) => ({
            id, name: id, surname: 'Test', gender, birthYear: 1, isDeceased: false,
            professions: roles.map(role => ({ id: role, name: role, skillLevel: 10 }))
        });
        data.characters = [
            person('ana', 'female', ['role_cook']),
            person('bo', 'male', []),
            person('monk', 'male', ['role_cook', 'role_monk'])
        ];
        if (window.saveMasterData() !== true) throw new Error('seed save failed');
    });
    await page.reload();

    const result = await page.evaluate(() => {
        const picked = new Set();
        for (let i = 0; i < 20; i++) {
            const rolls = Array.from({ length: 40 }, Math.random);
            window.MatchmakingQueries.findSurpriseMatches({ rolls })
                .forEach(match => { picked.add(match.a); picked.add(match.b); });
        }
        return {
            monk: window.RoleQueries.isExcludedFromMatchmaking('monk'),
            cook: window.RoleQueries.isExcludedFromMatchmaking('ana'),
            picked: [...picked].sort()
        };
    });

    assert.deepEqual(result, { monk: true, cook: false, picked: ['ana', 'bo'] });
    assert.match(await page.locator('[data-id="monk"]').innerText(), /no auto-match/);
    assert.deepEqual(errors, []);
    await context.close();
});
