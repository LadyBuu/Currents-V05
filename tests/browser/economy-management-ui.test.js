'use strict';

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

async function openCharacterEconomy() {
    const context = await browser.newContext();
    await context.route(/fonts\\.(googleapis|gstatic)\\.com/, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + 'CharacterManager.html');
    await page.waitForFunction(() => window.CharacterCreationCommands
        && window.EconomyManagementUI && window.EmploymentHistory
        && window.RecurringPayments && window.CharacterUIState);
    await page.evaluate(() => {
        const make = (id, gender) => {
            const result = window.CharacterCreationCommands.createCharacter({
                id, name: id, surname: 'EconomyTest', gender, birthYear: 1
            });
            if (!result || !result.success && !result.data) {
                throw new Error('Could not create fixture character ' + id);
            }
        };
        make('economy-payer', 'female');
        make('economy-recipient', 'male');
        if (window.saveMasterData() !== true) throw new Error('Could not save economy fixtures.');
        window.CharacterUIState.setSelectedCharacterId('economy-payer');
    });
    await page.reload();
    await page.waitForFunction(() => window.EconomyManagementUI
        && window.EmploymentHistory && window.RecurringPayments);
    await page.locator('[data-tab="economy"]').click();
    return { context, page, errors };
}

test('employment manager creates and persists an explicitly entered dated job', async () => {
    const { context, page, errors } = await openCharacterEconomy();
    await page.locator('[data-action="manage-employment"]').click();
    const form = page.locator('form[data-form="employment"]');
    await form.waitFor();
    await form.locator('[name="employerName"]').fill('Harbour Clinic');
    await form.locator('[name="roleName"]').fill('Nurse');
    await form.locator('[name="startDate"]').fill('2026-01-15');
    await form.locator('[name="salary"]').fill('');
    await form.getByRole('button', { name: 'Add employment' }).click();

    const record = await page.evaluate(() => window.EmploymentHistory.getHistory('economy-payer')[0]);
    assert.ok(record);
    assert.ok(record.id, 'new employment record receives an ID');
    assert.equal(record.employerName, 'Harbour Clinic');
    assert.equal(record.roleName, 'Nurse');
    assert.equal(record.startDate, '2026-01-15');
    assert.equal(record.salary, null, 'unknown salary remains unknown');
    assert.deepEqual(errors, []);

    await page.reload();
    const persisted = await page.evaluate(() => window.EmploymentHistory.getHistory('economy-payer')[0]);
    assert.equal(persisted.id, record.id);
    assert.equal(persisted.salary, null);
    await context.close();
});

test('recurring payment manager creates a character-to-character schedule without moving balances', async () => {
    const { context, page, errors } = await openCharacterEconomy();
    const before = await page.evaluate(() => ({
        payer: window.CharacterQueries.getCharacter('economy-payer').wealth || 0,
        recipient: window.CharacterQueries.getCharacter('economy-recipient').wealth || 0
    }));
    await page.locator('[data-action="manage-recurring"]').click();
    await page.getByRole('button', { name: 'Create recurring payment' }).click();
    const form = page.locator('form[data-form="recurring"]');
    await form.waitFor();
    await form.locator('[name="payerId"]').selectOption('economy-payer');
    await form.locator('[name="recipientId"]').selectOption('economy-recipient');
    await form.locator('[name="amount"]').fill('125');
    await form.locator('[name="currency"]').fill('EUR');
    await form.locator('[name="startDate"]').fill('2026-01-01');
    await form.locator('[name="nextDueDate"]').fill('2026-01-01');
    await form.getByRole('button', { name: 'Create schedule' }).click();

    const schedule = await page.evaluate(() => window.RecurringPayments.getRecurringPayments({
        payerType: 'character', payerId: 'economy-payer',
        recipientType: 'character', recipientId: 'economy-recipient'
    })[0]);
    assert.ok(schedule);
    assert.equal(schedule.amount, 125);
    assert.equal(schedule.currency, 'EUR');
    assert.equal(schedule.frequency, 'monthly');
    assert.equal(schedule.status, 'active');
    assert.deepEqual(await page.evaluate(() => ({
        payer: window.CharacterQueries.getCharacter('economy-payer').wealth || 0,
        recipient: window.CharacterQueries.getCharacter('economy-recipient').wealth || 0
    })), before, 'creating a schedule must not execute a transfer');
    assert.deepEqual(errors, []);

    await page.reload();
    const persisted = await page.evaluate(id => window.RecurringPayments.getRecurringPayments({}).find(p => p.id === id), schedule.id);
    assert.equal(persisted.id, schedule.id);
    assert.equal(persisted.nextDueDate, '2026-01-01');
    await context.close();
});
