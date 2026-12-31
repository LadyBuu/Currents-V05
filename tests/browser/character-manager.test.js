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

// Same world as the disaster tests: two same-named towns, a skipped hierarchy level, and residents located only
// by birthplace or move history.
async function seededPage(name) {
    const context = await browser.newContext();
    await context.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + name);
    await page.evaluate(() => {
        const data = window.masterData.data;
        data.locationTypes = ['World', 'Country', 'Region', 'Town'].map((label, i) =>
            ({ id: 'type-' + i, name: label, displayName: label, priority: i }));
        const place = (id, displayName, type, parentId) =>
            ({ id, name: displayName, displayName, typeId: 'type-' + type, parentId, status: 'active' });
        data.places = [
            place('world', 'World', 0, null),
            place('land', 'Land', 1, 'world'),
            place('region', 'Region', 2, 'land'),
            place('harbour-a', 'Harbour', 3, 'region'),
            // Town directly under a Country: the Region level is skipped.
            place('harbour-b', 'Harbour', 3, 'land')
        ];
        const person = (id, gender, birthplaceId, moves) => ({
            id, name: id, surname: 'Test', gender, birthYear: 1,
            birthplaceId, moves: moves || [], isDeceased: false
        });
        data.characters = [
            person('ana', 'female', 'harbour-a'),
            person('bo', 'male', 'harbour-b', [{ year: 5, locationId: 'harbour-a' }]),
            person('cy', 'male', 'harbour-b')
        ];
        window.masterData.currentYear = 30;
        if (window.saveMasterData() !== true) throw new Error('seed save failed');
    });
    await page.reload();
    return { context, page, errors };
}


test('overview relationship names open the selected character identity profile', async () => {
    const { context, page, errors } = await seededPage('CharacterManager.html');
    const kidId = await page.evaluate(() => {
        const made = window.CharacterCreationCommands.createCharacter(
            { name: 'kid', surname: 'Test', gender: 'male', birthYear: 20 });
        const result = window.FamilyCommands.setParent(made.data.id, 'ana', {
            parentType: 'biological', parentRole: 'mother', startYear: 20, allowReplace: false
        });
        if (!result || result.success !== true) throw new Error('family link failed: ' + result?.reason);
        window.CharacterUIState.setSelectedCharacterId('ana');
        return made.data.id;
    });
    await page.click('[data-tab="overview"]');
    await page.getByRole('button', { name: 'kid Test', exact: true }).click();
    assert.equal(await page.evaluate(() => window.CharacterUIState.getSelectedCharacterId()), kidId);
    assert.equal(await page.locator('[data-tab="identity"]').getAttribute('aria-selected'), 'true');
    assert.deepEqual(errors, []);
    await context.close();
});

test('Add Biological Child selector supports cancellation and commits a valid child link', async () => {
    const { context, page, errors } = await seededPage('CharacterManager.html');
    const childId = await page.evaluate(() => {
        const made = window.CharacterCreationCommands.createCharacter(
            { name: 'eligible', surname: 'Child', gender: 'female', birthYear: 20 });
        window.CharacterUIState.setSelectedCharacterId('ana');
        return made.data.id;
    });
    await page.click('[data-tab="family"]');
    const openSelector = async () => {
        await page.locator('[data-action="add-biological-child"]').click();
        const selector = page.locator('.selector-container[data-selector="character"]');
        await selector.waitFor({ timeout: 5000 });
        return selector;
    };
    let selector = await openSelector();
    assert.equal(await selector.locator('#charGender').count(), 1);
    assert.equal(await selector.locator('#charStatus').count(), 1);
    assert.equal(await selector.locator('#charAgeGroup').count(), 1);
    assert.match(await selector.innerText(), /eligible Child/);
    assert.doesNotMatch(await selector.innerText(), /ana Test/);

    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('.selector-container[data-selector="character"]') === null);
    assert.deepEqual(await page.evaluate(() => window.FamilyQueries.getBiologicalChildIds('ana')), []);

    selector = await openSelector();
    await selector.locator('.selector-item[data-id="' + childId + '"]').click();
    await page.waitForFunction(id => window.FamilyQueries.getBiologicalChildIds('ana').includes(id), childId);
    assert.equal(await page.locator('.selector-container[data-selector="character"]').count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
});

test('characters created in one session are all visible without a reload', async () => {
    const { context, page, errors } = await seededPage('CharacterManager.html');
    const seen = await page.evaluate(() => ['dee', 'eli'].map(name => {
        const made = window.CharacterCreationCommands.createCharacter(
            { name, surname: 'Test', gender: 'female', birthYear: 1 });
        return !!window.CharacterState.getCharacter(made.data.id);
    }));
    assert.deepEqual(seen, [true, true]);
    assert.equal(await page.evaluate(() => window.getCharacters().length), 5);
    assert.deepEqual(errors, []);
    await context.close();
});

async function officeHolder(page) {
    await page.evaluate(() => {
        const ok = (label, r) => { if (!r || r.success === false) throw new Error(label + ': ' + r?.reason); };
        ok('religion', window.ReligionCommands.createReligion({ name: 'Faith' }));
        const religionId = window.masterData.data.religions[0].id;
        ok('leader', window.ReligionCommands.setReligionLeader(religionId, 'ana', { startYear: 2 }));
        ok('house', window.HouseholdCommands.createHousehold({ name: 'House', locationId: 'harbour-a' }));
        const houseId = window.masterData.data.households[0].id;
        ok('ana joins', window.HouseholdCommands.addMember(houseId, 'ana', 'family'));
        ok('bo joins', window.HouseholdCommands.addMember(houseId, 'bo', 'family'));
        ok('head', window.HouseholdCommands.setHead(houseId, 'ana'));
        window.saveMasterData();
    });
}

const offices = page => page.evaluate(() => ({
    leader: window.masterData.data.religions[0].leader,
    heads: window.masterData.data.households[0].members.filter(m => m.isHead).map(m => m.characterId),
    ids: window.masterData.data.characters.map(c => c.id)
}));

async function openIdentity(page, name) {
    await page.locator('[data-action="select-character"]', { hasText: name }).first().click();
    await page.click('[data-tab="identity"]');
}

test('killing from the Character Manager releases the offices held', async () => {
    const { context, page, errors } = await seededPage('CharacterManager.html');
    await officeHolder(page);
    await openIdentity(page, 'ana');
    await page.locator('[data-action="kill-character"]').click();
    await page.getByRole('button', { name: 'Confirm Death' }).click();
    // The modal saves just after closing; storage is encoded, so wait briefly.
    await page.waitForTimeout(1000);
    await page.reload();
    const after = await offices(page);
    assert.equal(after.leader, null);
    assert.deepEqual(after.heads, ['bo']);
    assert.deepEqual(errors, []);
    await context.close();
});

test('the Delete Character button deletes and releases the offices held', async () => {
    const { context, page, errors } = await seededPage('CharacterManager.html');
    await officeHolder(page);
    await openIdentity(page, 'ana');
    await page.getByRole('button', { name: 'Delete Character' }).click();
    await page.getByRole('button', { name: 'Yes' }).click();
    // The modal saves just after closing; storage is encoded, so wait briefly.
    await page.waitForTimeout(1000);
    await page.reload();
    const after = await offices(page);
    assert.deepEqual(after.ids, ['bo', 'cy']);
    assert.equal(after.leader, null);
    assert.deepEqual(after.heads, ['bo']);
    assert.deepEqual(errors, []);
    await context.close();
});

test('family rules: parent age, readable errors and ending an adoption', async () => {
    const { context, page, errors } = await seededPage('CharacterManager.html');
    const result = await page.evaluate(() => {
        const made = window.CharacterCreationCommands.createCharacter(
            { name: 'kid', surname: 'Test', gender: 'female', birthYear: 20 });
        const kid = made.data.id, F = window.FamilyCommands;
        // setParent(child, parent). The start year is ana's birth year, before
        // the much younger "parent" exists.
        const young = F.setParent('ana', kid,
            { parentType: 'biological', parentRole: 'mother', startYear: 1 });
        F.createAdoption(kid, 'ana', { parentRole: 'mother', bypassConsent: true });
        window.ChildrenCommands.recordAdoptionMetadata(kid, 'ana', { year: 25, type: 'legal' });
        const ended = F.removeAdoption(kid, 'ana', { endYear: 26 });
        return {
            young: young.reason, ended: ended.success,
            records: window.ChildrenQueries.getAdoptionsForChild(kid).map(r => r.status)
        };
    });
    assert.equal(result.young, 'The parent cannot be younger than the child.');
    assert.equal(result.ended, true);
    assert.deepEqual(result.records, ['ended']);
    assert.deepEqual(errors, []);
    await context.close();
});

test('automatic births respect both parents\' age limits', async () => {
    const { context, page, errors } = await seededPage('CharacterManager.html');
    const result = await page.evaluate(() => {
        const make = (name, gender, birthYear) => window.CharacterCreationCommands
            .createCharacter({ name, surname: 'Test', gender, birthYear }).data.id;
        window.masterData.currentYear = window.getCurrentYear();
        const now = window.getCurrentYear();
        const mum = make('mum', 'female', now - 30);
        const batch = father => window.ChildrenGenerator.generateBatchBirthData(mum, father, 6);
        const ages = (id, born) => {
            const r = batch(id);
            return r.success ? r.proposals.map(p => p.birthYear - born) : null;
        };
        return {
            child: batch(make('boy', 'male', now - 5)).success,
            ancient: batch(make('elder', 'male', now - 120)).success,
            teen: ages(make('teen', 'male', now - 15), now - 15),
            old: ages(make('old', 'male', now - 100), now - 100)
        };
    });
    assert.equal(result.child, false);
    assert.equal(result.ancient, false);
    assert.ok(result.teen.every(age => age >= 13), String(result.teen));
    assert.ok(result.old.every(age => age <= 90), String(result.old));
    assert.deepEqual(errors, []);
    await context.close();
});

test('the Events surrogacy list renders an arrangement', async () => {
    const { context, page, errors } = await seededPage('EventsManager.html');
    const made = await page.evaluate(() =>
        window.ChildrenCommands.recordSurrogacyArrangement('bo', 'ana',
            { type: 'traditional', childCount: 1, arrangementYear: 30, birthYear: 31 }));
    assert.equal(made.success, true, made.reason);
    await page.click('#eventsTabStrip [data-tab="surrogacy"]');
    await page.locator('.events-surrogacy-row').waitFor({ timeout: 5000 });
    assert.match(await page.locator('.events-surrogacy-row').innerText(), /ana/);
    assert.deepEqual(errors, []);
    await context.close();
});

test('completing a future surrogacy delivers the arranged babies', async () => {
    const { context, page, errors } = await seededPage('EventsManager.html');
    const result = await page.evaluate(() => {
        const arrangements = () => window.masterData.data.surrogacyArrangements[0];
        window.masterData.data.currentYear = 30;
        const made = window.ChildrenCommands.recordSurrogacyArrangement('bo', 'ana',
            { type: 'traditional', childCount: 2, arrangementYear: 30, birthYear: 31 });
        const id = made.arrangementId;
        const early = window.ChildrenCommands.completeSurrogacyArrangement(id, { birthYear: 31 });
        window.masterData.data.currentYear = 31;
        const done = window.ChildrenCommands.completeSurrogacyArrangement(id, { birthYear: 31 });
        const born = window.masterData.data.characters.filter(c => c.birthYear === 31);
        return { early: early.success, done: done.success, born: born.length,
            listed: arrangements().childIds.length };
    });
    assert.deepEqual(result, { early: false, done: true, born: 2, listed: 2 });
    assert.deepEqual(errors, []);
    await context.close();
});

test('every page that can create characters loads what creation needs', () => {
    const root = require('node:path').join(__dirname, '..', '..');
    const fs = require('node:fs');
    const missing = fs.readdirSync(root)
        .filter(name => name.endsWith('.html') && !name.startsWith('GENERIC'))
        .filter(name => {
            const html = fs.readFileSync(require('node:path').join(root, name), 'utf8');
            return html.includes('character-creation-commands.js') &&
                !html.includes('cross-domain-transaction.js');
        });
    assert.deepEqual(missing, []);
});

test('the Retry save button is hidden until a save fails', async () => {
    const { context, page } = await seededPage('CharacterManager.html');
    assert.equal(await page.locator('#saveRetryBtn').isVisible(), false);
    await context.close();
});

test('death ends a government post and deletion removes it', async () => {
    const { context, page, errors } = await seededPage('CharacterManager.html');
    const result = await page.evaluate(() => {
        const data = window.masterData.data;
        data.currentYear = 30;
        const post = (id, characterId) => ({ id, characterId, positionId: 'p', startYear: 20, endYear: null });
        data.governmentDepartments = [{ id: 'd', name: 'Treasury', positions: [{ id: 'p', name: 'Clerk' }],
            assignments: [post('a1', 'ana'), post('a2', 'bo')] }];
        const killed = window.killCharacter
            ? window.killCharacter('ana', { deathCause: 'natural', deathYear: 30 })
            : window.CharacterLifecycle.killCharacter('ana', { deathCause: 'natural', deathYear: 30 });
        const ended = data.governmentDepartments[0].assignments[0].endYear;
        const gone = window.CharacterDeletionCommands.deleteCharacter('bo');
        return { killed: killed.success, ended, gone: gone.success,
            left: data.governmentDepartments[0].assignments.map(a => a.id) };
    });
    assert.deepEqual(result, { killed: true, ended: 30, gone: true, left: ['a1'] });
    assert.deepEqual(errors, []);
    await context.close();
});

test('religion history buttons act on the row they sit in', async () => {
    const { context, page, errors } = await seededPage('CharacterManager.html');
    page.on('dialog', d => d.accept());
    await page.evaluate(() => {
        window.CharacterState.updateCharacter('ana', { religionHistory: [
            { year: 25, reason: 'later', fromReligionId: null, toReligionId: 'x' },
            { year: 10, reason: 'earlier', fromReligionId: null, toReligionId: 'y' }] });
    });
    await page.locator('[data-action="select-character"][data-character-id="ana"], [data-action="select-character"]', { hasText: 'ana' }).first().click();
    await page.click('[data-tab="identity"]');
    const rows = page.locator('[data-history-kind="religion"]');
    if (!await rows.first().isVisible()) {
        await page.locator('[data-action="toggle-section"]', { hasText: 'Religion History' }).click();
    }
    await rows.first().locator('[data-action="delete-religion-entry"]').click();
    const left = await page.evaluate(() =>
        window.getCharacterById('ana').religionHistory.map(e => e.reason));
    assert.deepEqual(left, ['later']);
    assert.deepEqual(errors, []);
    await context.close();
});

test('literacy level can be set and drives the literate flag', async () => {
    const { context, page, errors } = await seededPage('CharacterManager.html');
    await page.locator('[data-action="select-character"]', { hasText: 'ana' }).first().click();
    await page.click('[data-tab="skills"]');
    const set = async level => {
        await page.fill('[data-field="literacy-level"]', String(level));
        await page.click('[data-action="set-literacy-level"]');
        return page.evaluate(() => {
            const c = window.getCharacterById('ana');
            return [c.subjectProgress.literacy.level, c.isLiterate];
        });
    };
    assert.deepEqual(await set(55), [55, true]);
    assert.deepEqual(await set(10), [10, false]);
    assert.deepEqual(errors, []);
    await context.close();
});

test('picker badges mark gender, death, shared home and kinship', async () => {
    const { context, page, errors } = await seededPage('CharacterManager.html');
    const text = await page.evaluate(() => {
        window.FamilyCommands.setParent('cy', 'ana',
            { parentType: 'biological', parentRole: 'mother', startYear: 20 });
        window.CharacterState.updateCharacter('ana', { gender: 'female', isDeceased: true, deathYear: 25 });
        const box = document.createElement('div');
        box.innerHTML = window.CharacterPickerKit.badges('ana', 'cy');
        return Array.from(box.children).map(el => el.getAttribute('aria-label'));
    });
    assert.ok(text.includes('Female'), String(text));
    assert.ok(text.includes('Deceased'), String(text));
    assert.ok(text.includes('Blood relative: mother'), String(text));
    assert.deepEqual(errors, []);
    await context.close();
});

test('education and subject progress writes are accepted', async (t) => {
    const s = await seededPage('CharacterManager.html');
    t.after(() => s.context.close());
    const results = await s.page.evaluate(() => {
        const C = window.CharacterCommands;
        return [
            C.initializeEducationContainers('ana'),
            C.recordEducationEnrollment('ana', 'school', { enrolledYear: 20 }),
            C.appendEducationHistory('ana', { institutionId: 'school', year: 20 }),
            C.ensureSubjectProgress('ana', 'maths', { level: 10 })
        ].map(r => r.success || r.reason);
    });
    assert.deepStrictEqual(results, [true, true, true, true]);
});

test('picker relationship filter tells partnered from single', async (t) => {
    const s = await seededPage('CharacterManager.html');
    t.after(() => s.context.close());
    const result = await s.page.evaluate(() => {
        const made = window.RomanceCommands.startCommittedRelationship('ana', 'bo', { startYear: 20 });
        const host = document.body.appendChild(document.createElement('div'));
        const filters = window.CharacterPickerKit.mountFilters(host, { show: { status: true } });
        const select = host.querySelector('[data-pick="status"]');
        const run = value => {
            select.value = value;
            select.dispatchEvent(new Event('change', { bubbles: true }));
            return ['ana', 'bo', 'cy'].filter(filters.matches);
        };
        return { made: made.success || made, partnered: run('partnered'), single: run('single') };
    });
    assert.deepStrictEqual(result, { made: true, partnered: ['ana', 'bo'], single: ['cy'] });
});


test('a deceased character can be restored without undoing household succession', async () => {
    const { context, page, errors } = await seededPage('CharacterManager.html');
    await officeHolder(page);
    await openIdentity(page, 'ana');
    await page.locator('[data-action="kill-character"]').click();
    await page.getByRole('button', { name: 'Confirm Death' }).click();
    await page.waitForTimeout(1000);

    await page.getByRole('button', { name: 'Restore to Living' }).click();
    await page.getByRole('button', { name: 'Restore to Living', exact: true }).last().click();
    await page.waitForTimeout(1000);
    await page.reload();

    const result = await page.evaluate(() => {
        const c = window.CharacterState.getCharacter('ana');
        return {
            living: c.isDeceased === false,
            deathYear: c.deathYear,
            deathCause: c.deathCause,
            lifeEvents: c.lifeEvents,
            murder: c.isMurder,
            execution: c.isExecution,
            offices: {
                leader: window.masterData.data.religions[0].leader,
                heads: window.masterData.data.households[0].members
                    .filter(m => m.isHead).map(m => m.characterId)
            }
        };
    });
    assert.equal(result.living, true);
    assert.equal(result.deathYear, 1250,
        'restoration preserves the dated death record instead of erasing history');
    assert.equal(typeof result.deathCause, 'string');
    assert.ok(result.deathCause.length > 0);
    assert.equal(result.murder, false);
    assert.equal(result.execution, false);
    assert.ok(Array.isArray(result.lifeEvents));
    assert.deepEqual(result.lifeEvents.slice(-2).map(event => [event.type, event.year]), [
        ['death', 1250], ['resurrection', 1250]
    ]);
    assert.equal(result.offices.leader, null);
    assert.deepEqual(result.offices.heads, ['bo']);
    assert.deepEqual(errors, []);
    await context.close();
});


test('Economy tab creates bank accounts and records a cash deposit', async () => {
    const { context, page, errors } = await seededPage('CharacterManager.html');
    await page.evaluate(() => {
        const r = window.CharacterCommands.updateCharacterFields('ana', { wealth: 100 });
        if (!r || r.success !== true) throw new Error('could not seed cash balance');
        window.saveMasterData();
        window.CharacterUIState.setSelectedCharacterId('ana');
    });
    await page.click('[data-tab="economy"]');
    await page.locator('#character-pane-economy form[data-form="account"] input[name="name"]').fill('Savings');
    await page.locator('#character-pane-economy form[data-form="account"] button[type="submit"]').click();
    await page.waitForFunction(() => window.masterData.data.characterBankAccounts && window.masterData.data.characterBankAccounts.length === 1);
    const accountId = await page.evaluate(() => window.masterData.data.characterBankAccounts[0].id);
    const payment = page.locator('#character-pane-economy form[data-form="payment"]');
    await payment.locator('select[name="type"]').selectOption('deposit');
    await payment.locator('select[name="account"]').selectOption(accountId);
    await payment.locator('input[name="amount"]').fill('35');
    await payment.locator('button[type="submit"]').click();
    await page.waitForFunction(() => window.CharacterEconomy.getFinance('ana').bankBalance === 35);
    const finance = await page.evaluate(() => window.CharacterEconomy.getFinance('ana'));
    assert.equal(finance.cashOnHand, 65);
    assert.equal(finance.bankBalance, 35);
    assert.equal(finance.liquidFortune, 100);
    assert.equal(finance.transactions.length, 1);
    assert.deepEqual(errors, []);
    await context.close();
});
