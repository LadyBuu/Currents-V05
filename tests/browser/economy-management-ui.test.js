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

async function openCharacterEconomy() {
    const context = await browser.newContext();
    await context.route(/fonts\.(googleapis|gstatic)\\.com/, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + 'CharacterManager.html');
    await page.waitForFunction(() => window.CharacterCreationCommands
        && window.EconomyManagementUI && window.EmploymentHistory
        && window.RecurringPayments && window.CharacterUIState);
    await page.evaluate(() => {
        const payer = window.CharacterCreationCommands.createCharacter({
            name: 'Economy Payer', surname: 'Test', gender: 'female', birthYear: 1
        });
        const recipient = window.CharacterCreationCommands.createCharacter({
            name: 'Economy Recipient', surname: 'Test', gender: 'male', birthYear: 1
        });
        if (!payer || payer.success !== true || !recipient || recipient.success !== true) {
            throw new Error('Could not create economy fixture characters.');
        }
        sessionStorage.setItem('economyPayerId', payer.data.id);
        sessionStorage.setItem('economyRecipientId', recipient.data.id);
        if (window.saveMasterData() !== true) throw new Error('Could not save economy fixtures.');
    });
    await page.reload();
    await page.waitForFunction(() => window.EconomyManagementUI
        && window.EmploymentHistory && window.RecurringPayments);
    const ids = await page.evaluate(() => {
        const payerId = sessionStorage.getItem('economyPayerId');
        const recipientId = sessionStorage.getItem('economyRecipientId');
        window.CharacterUIState.setSelectedCharacterId(payerId);
        return { payerId, recipientId };
    });
    await page.locator('[data-tab="economy"]').click();
    return { context, page, errors, ids };
}

test('employment manager creates and persists an explicitly entered dated job', async () => {
    const { context, page, errors, ids } = await openCharacterEconomy();
    await page.locator('[data-action="manage-employment"]').click();
    await page.getByRole('button', { name: 'Add employment' }).click();
    const form = page.locator('form[data-form="employment"]');
    await form.waitFor();
    await form.locator('[name="employerName"]').fill('Harbour Clinic');
    await form.locator('[name="roleName"]').fill('Nurse');
    await form.locator('[name="startDate"]').fill('2026-01-15');
    await form.locator('[name="salary"]').fill('');
    await form.getByRole('button', { name: 'Add employment' }).click();

    const record = await page.evaluate(id => window.EmploymentHistory.getHistory(id)[0], ids.payerId);
    assert.ok(record);
    assert.ok(record.id, 'new employment record receives an ID');
    assert.equal(record.employerName, 'Harbour Clinic');
    assert.equal(record.roleName, 'Nurse');
    assert.equal(record.startDate, '2026-01-15');
    assert.equal(record.salary, null, 'unknown salary remains unknown');
    assert.deepEqual(errors, []);

    await page.reload();
    const persisted = await page.evaluate(id => window.EmploymentHistory.getHistory(id)[0], ids.payerId);
    assert.equal(persisted.id, record.id);
    assert.equal(persisted.salary, null);
    await context.close();
});

test('recurring payment manager creates a character-to-character schedule without moving balances', async () => {
    const { context, page, errors, ids } = await openCharacterEconomy();
    const before = await page.evaluate(() => (window.masterData.data.financialTransfers || []).length);
    await page.locator('[data-action="manage-recurring"]').click();
    await page.getByRole('button', { name: 'Create recurring payment' }).click();
    const form = page.locator('form[data-form="recurring"]');
    await form.waitFor();
    await form.locator('[name="payerId"]').selectOption(ids.payerId);
    await form.locator('[name="recipientId"]').selectOption(ids.recipientId);
    await form.locator('[name="amount"]').fill('125');
    await form.locator('[name="startDate"]').fill('2026-01-01');
    await form.locator('[name="nextDueDate"]').fill('2026-01-01');
    await form.getByRole('button', { name: 'Create schedule' }).click();

    const schedule = await page.evaluate(({ payerId, recipientId }) => window.RecurringPayments.getRecurringPayments({
        payerType: 'character', payerId,
        recipientType: 'character', recipientId
    })[0], ids);
    assert.ok(schedule);
    assert.equal(schedule.amount, 125);
    assert.equal(schedule.currency, 'G');
    assert.equal(schedule.frequency, 'monthly');
    assert.equal(schedule.status, 'active');
    assert.equal(await page.evaluate(() => (window.masterData.data.financialTransfers || []).length), before,
        'creating a schedule must not execute a transfer');
    assert.deepEqual(errors, []);

    await page.reload();
    const persisted = await page.evaluate(id => window.RecurringPayments.getRecurringPayments({}).find(p => p.id === id), schedule.id);
    assert.equal(persisted.id, schedule.id);
    assert.equal(persisted.nextDueDate, '2026-01-01');

    await page.locator('[data-action="manage-recurring"]').click();
    await page.locator('[data-action="edit"][data-id="' + schedule.id + '"]').click();
    const edit = page.locator('form[data-form="recurring"][data-id="' + schedule.id + '"]');
    await edit.waitFor();
    await edit.locator('[name="amount"]').fill('150');
    await edit.locator('[name="frequency"]').selectOption('annual');
    await edit.getByRole('button', { name: 'Save schedule' }).click();
    const updated = await page.evaluate(id => window.RecurringPayments.getRecurringPayments({})
        .find(payment => payment.id === id), schedule.id);
    assert.equal(updated.amount, 150);
    assert.equal(updated.frequency, 'annual');

    await page.locator('[data-action="pause"][data-id="' + schedule.id + '"]').click();
    assert.equal(await page.evaluate(id => window.RecurringPayments.getRecurringPayments({})
        .find(payment => payment.id === id).status, schedule.id), 'paused');
    await page.locator('[data-action="resume"][data-id="' + schedule.id + '"]').click();
    assert.equal(await page.evaluate(id => window.RecurringPayments.getRecurringPayments({})
        .find(payment => payment.id === id).status, schedule.id), 'active');
    assert.deepEqual(errors, []);
    await context.close();
});
