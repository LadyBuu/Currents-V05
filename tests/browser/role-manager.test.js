require('./helpers/world-ready');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

test('a role is created with a picked icon and listed under its category', async (t) => {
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
    await page.goto(`http://127.0.0.1:${server.address().port}/RoleManager.html`);

    await page.click('#createRoleBtn');
    await page.fill('#newRoleName', 'Smith');
    await page.selectOption('#newRoleCategory', 'craft');
    await page.click('.role-icons label[title="sword"]');
    await page.getByRole('button', { name: 'Create Role' }).click();

    const row = page.locator('#roleListContainer .role-row', { hasText: 'Smith' });
    await row.waitFor();
    assert.match(await row.textContent(), /0 holders/);
    assert.match(await page.locator('#roleListContainer summary').textContent(), /Craftsmanship \(1\)/);
    assert.equal(await page.evaluate(() => window.RoleState.getAllRoles()[0].icon), 'SWORD');
    await row.click();
    assert.equal(await row.getAttribute('aria-pressed'), 'true');
    await page.fill('#roleSearchInput', 'zzz');
    await row.waitFor({ state: 'detached' });
    await page.fill('#roleSearchInput', 'smi');
    await row.waitFor();
    assert.deepEqual(errors, []);
});
