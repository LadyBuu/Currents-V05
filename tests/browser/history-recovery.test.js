require('./helpers/world-ready');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

const WORLD = {
    currentYear: 30,
    characters: [{ id: 'a', name: 'Ada', gender: 'female', birthYear: 1, wealth: 40 }],
    residences: [{ id: 'r', name: 'Old Mill', builtYear: 5, units: [],
        ownerType: 'character', ownerId: 'a', ownerSince: 12 }],
    characterBankAccounts: [{ id: 'bank_account_1', characterId: 'a', name: 'Savings', openedYear: 10,
        balance: 25, status: 'open' }],
    characterFinancialTransactions: [{ id: 'p', year: 11, amount: 25, toAccountId: 'bank_account_1',
        toCharacterId: 'a' }]
};

test('Data Manager recovers dated legacy history and lists what stays unknown', async (t) => {
    const server = http.createServer((req, res) => {
        const file = path.resolve(ROOT, '.' + decodeURIComponent((req.url || '/').split('?')[0]));
        if (!file.startsWith(ROOT + path.sep)) { res.statusCode = 403; return res.end(); }
        fs.readFile(file, (err, body) => {
            if (err) { res.statusCode = 404; return res.end(); }
            res.setHeader('content-type', TYPES[path.extname(file)] || 'text/plain');
            res.end(body);
        });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const browser = await chromium.launch(process.env.CHROMIUM_PATH
        ? { executablePath: process.env.CHROMIUM_PATH } : {});
    t.after(async () => { await browser.close(); server.close(); });
    const page = await browser.newPage();
    await page.route(/fonts\.(googleapis|gstatic)/, (route) => route.abort());
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const base = `http://127.0.0.1:${server.address().port}/`;

    await page.goto(base + 'DataManager.html');
    await page.evaluate(async (world) => {
        Object.assign(window.masterData.data, world);
        await window.saveMasterData();
    }, WORLD);
    await page.waitForTimeout(500);
    await page.reload();
    await page.setViewportSize({ width: 360, height: 780 });
    await page.click('[data-tab="history"]');
    const pane = page.locator('#tab-history');
    await pane.getByText('Old Mill: owner since 12').waitFor();
    await pane.locator('summary', { hasText: 'Character cash (1)' }).click();
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    page.once('dialog', (dialog) => dialog.accept());
    await pane.getByRole('button', { name: 'Recover 2 records' }).click();
    await pane.getByText('Nothing to recover').waitFor();

    await page.waitForTimeout(500);
    await page.reload();
    const saved = await page.evaluate(() => ({
        owner: window.masterData.data.residences[0].ownershipHistory[0].year,
        bank: window.masterData.data.characterBankAccounts[0].historyCompleteFromYear
    }));
    assert.deepEqual(saved, { owner: 12, bank: 10 });
    assert.deepEqual(errors, []);
});
