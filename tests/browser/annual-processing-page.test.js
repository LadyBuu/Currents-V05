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
        const requested = decodeURIComponent((req.url || '/').split('?')[0]);
        const file = path.resolve(root, '.' + requested);
        if (!file.startsWith(root + path.sep) && file !== root) {
            res.statusCode = 403;
            return res.end();
        }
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

test('Annual 01 page boots its full world stack and exposes a read-only preflight', async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(base + 'AnnualProcessing.html');
    await page.waitForFunction(() =>
        window.worldReady === true &&
        typeof window.processFullAnnualUpdate === 'function' &&
        typeof window.getAnnualProcessingPreflight === 'function'
    );

    const result = await page.evaluate(() => {
        const before = JSON.stringify(window.masterData.data.annualProcessingRuns || []);
        const year = window.getCurrentYearSafe();
        const preflight = window.getAnnualProcessingPreflight(year, {
            showToast: false,
            collectTaxes: false,
            processResidences: false
        });
        const after = JSON.stringify(window.masterData.data.annualProcessingRuns || []);
        return {
            year,
            ready: preflight.ready,
            blockers: preflight.blockers,
            runLedgerUnchanged: before === after,
            hasHouseholdQueries: typeof window.HouseholdQueries?.getAllHouseholds === 'function',
            hasHouseholdStateRecordAccess: typeof window.HouseholdState?._internal?.getHouseholdRecord === 'function',
            hasEducation: typeof window.EducationAnnual?.processAnnualEducation === 'function',
            hasIndustry: typeof window.IndustryProcessor?.processAllEnterprises === 'function',
            hasSettlements: typeof window.SettlementAnnualProcessor?.processAllSettlementsAnnual === 'function'
        };
    });

    assert.deepEqual(errors, []);
    assert.equal(result.runLedgerUnchanged, true, 'preflight must not write an annual attempt record');
    assert.equal(result.hasHouseholdQueries, true);
    assert.equal(result.hasHouseholdStateRecordAccess, true);
    assert.equal(result.hasEducation, true);
    assert.equal(result.hasIndustry, true);
    assert.equal(result.hasSettlements, true);
    assert.ok(Array.isArray(result.blockers));
    assert.equal(result.ready, true, 'supported annual stages should pass preflight: ' + result.blockers.join('; '));

    await context.close();
});
