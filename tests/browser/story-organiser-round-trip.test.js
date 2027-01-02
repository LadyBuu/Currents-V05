'use strict';

// INTEROP-01: Story Organiser export/import round trip.
//
// Currents exports a `type: 'master'` envelope that Story Organiser's Currents
// adapter imports. Story's own export produces a `format: 'hollow-blades'`
// envelope, which is the only shape Currents' story import accepts. The real
// round trip is therefore:
//
//   Currents story export -> Story imports (Currents adapter)
//                         -> Story hollow export
//                         -> Currents story import
//
// These tests emulate Story's side (the field mapping of
// Story-Manager js/character-interchange.js and exportHollow()) so the
// Currents half of the contract is covered end to end in a real browser:
// export downloads, real file selection, merge behaviour, malformed input
// rejection and persistence after reload.
//
// The implementation is intentionally untouched; if any assertion here fails,
// the fix belongs to the import/export owner (see INTEROP-01 boundary).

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
        const requested = decodeURIComponent(req.url.split('?')[0]);
        const file = path.resolve(root, '.' + requested);
        if (!file.startsWith(root + path.sep)) {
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
    base = 'http://127.0.0.1:' + server.address().port + '/';
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
});

test.after(async () => {
    await browser?.close();
    server?.close();
});

async function openSeededCharacter() {
    const context = await browser.newContext();
    await context.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', async dialog => { await dialog.dismiss(); });
    await page.goto(base + 'CharacterManager.html');
    await page.evaluate(() => {
        const data = window.masterData.data;
        data.locationTypes = [{ id: 'town-type', name: 'Town', displayName: 'Town', priority: 1 }];
        data.places = [{ id: 'town', name: 'Test Town', displayName: 'Test Town',
            typeId: 'town-type', parentId: null, status: 'active' }];
        data.characters = [
            { id: 'ana', name: 'Ana', surname: 'Test', gender: 'female', birthYear: 1,
                birthplaceId: 'town', moves: [], isDeceased: false, wealth: 100, notes: 'seeded ana' },
            { id: 'bo', name: 'Bo', surname: 'Test', gender: 'male', birthYear: 2,
                birthplaceId: 'town', moves: [], isDeceased: false, wealth: 50 },
            { id: 'cy', name: 'Cy', surname: 'Test', gender: 'unknown', birthYear: 3,
                birthplaceId: 'town', moves: [], isDeceased: false, wealth: 25 }
        ];
        data.parentChildEdges = [
            { id: 'edge-1', childId: 'cy', parentId: 'ana', parentType: 'biological',
                parentRole: 'mother', startYear: 3, endYear: null, status: 'ongoing', notes: 'seeded edge' }
        ];
        data.relationships = [
            { id: 'rel-1', type: 'committed', status: 'ongoing', participantA: 'ana', participantB: 'bo',
                startYear: 10, endYear: null, attributes: ['married'], metadata: {}, createdAt: 1, updatedAt: 1 }
        ];
        data.currentYear = 30;
        window.masterData.currentYear = 30;
        // Saving writes RelationshipState over data.relationships, so load the seed into it first.
        window.RelationshipState.replaceAll(data.relationships);
        if (window.saveMasterData() !== true) throw new Error('seed save failed');
    });
    await page.reload();
    return { context, page, errors };
}

async function storyExportEnvelope(page) {
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#storyExportBtn').click();
    const download = await downloadPromise;
    assert.match(download.suggestedFilename(), /^worldbuilder_story_characters_.*\.json$/);
    return JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
}

// Emulates Story Organiser's side of the interchange: its Currents adapter
// (js/character-interchange.js) imports the master envelope, and exportHollow()
// later produces the hollow-blades envelope Currents imports back.
function storyHollowEnvelope(currentsEnvelope, mutate) {
    const data = currentsEnvelope.data;
    const characters = data.characters.map(source => {
        const character = {
            id: 'story-' + source.id,
            externalIds: Object.assign({ currents: source.id }, source.externalIds || {})
        };
        const name = String(source.name || '');
        const surname = String(source.surname || '');
        const parts = surname && name.toLowerCase().slice(-surname.length) === surname.toLowerCase()
            ? [name.slice(0, name.length - surname.length).trim(), surname]
            : [name, surname];
        character.firstName = parts[0];
        character.lastName = parts[1] || '';
        if (source.gender !== undefined) character.gender = source.gender;
        if (source.attraction !== undefined) character.attraction = source.attraction;
        if (source.birthYear !== undefined) character.birthYear = source.birthYear;
        character.deceased = source.isDeceased === true;
        if (source.deathYear !== undefined) character.deathYear = source.deathYear;
        if (source.notes) character.notes = source.notes;
        const appearance = source.appearance || {};
        ['eyes', 'hair', 'skin', 'height', 'weight', 'build', 'appearanceNotes']
            .forEach(key => { if (appearance[key] !== undefined) character[key] = appearance[key]; });
        return character;
    });
    const idByCurrents = {};
    characters.forEach(character => { idByCurrents[character.externalIds.currents] = character.id; });
    const parentChildEdges = data.parentChildEdges.map(edge => Object.assign({}, edge, {
        parentId: idByCurrents[edge.parentId] || edge.parentId,
        childId: idByCurrents[edge.childId] || edge.childId
    }));
    const envelope = {
        format: 'hollow-blades',
        formatVersion: 1,
        exportedAt: new Date().toISOString(),
        application: { name: 'Story Organiser', version: '1' },
        data: { characters: characters, parentChildEdges: parentChildEdges, teams: [] }
    };
    if (mutate) mutate(envelope);
    return envelope;
}

function hollowFile(envelope) {
    return {
        name: 'story-round-trip.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(envelope))
    };
}

async function importStoryFile(page, file) {
    const chooserPromise = page.waitForEvent('filechooser');
    await page.locator('#storyImportBtn').click();
    await (await chooserPromise).setFiles(file);
}

test('Story export produces a Currents master envelope with only the transfer domains', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const envelope = await storyExportEnvelope(page);

    assert.equal(envelope.type, 'master');
    assert.equal(envelope.version, '2.0');
    assert.deepEqual(Object.keys(envelope.data).sort(),
        ['characters', 'parentChildEdges', 'relationships'],
        'story export must not carry simulation domains');

    const ids = envelope.data.characters.map(character => character.id);
    assert.deepEqual(ids.sort(), ['ana', 'bo', 'cy']);
    // Export preserves stored character order.
    const storedOrder = await page.evaluate(() => window.masterData.data.characters.map(character => character.id));
    assert.deepEqual(ids, storedOrder);

    const ana = envelope.data.characters.find(character => character.id === 'ana');
    assert.equal(ana.name, 'Ana');
    assert.equal(ana.surname, 'Test');
    assert.equal(ana.birthYear, 1);

    const edge = envelope.data.parentChildEdges.find(candidate => candidate.childId === 'cy');
    assert.ok(edge, 'seeded family edge was exported');
    assert.equal(edge.parentId, 'ana');
    assert.equal(edge.parentType, 'biological');
    assert.equal(edge.parentRole, 'mother');
    assert.equal(edge.startYear, 3);
    assert.equal(edge.status, 'ongoing');

    const relationship = envelope.data.relationships.find(candidate => candidate.id === 'rel-1');
    assert.ok(relationship, 'seeded social relationship was exported');
    assert.deepEqual(relationship.attributes, ['married']);
    assert.equal(relationship.participantA, 'ana');
    assert.equal(relationship.participantB, 'bo');

    assert.deepEqual(errors, []);
    await context.close();
});

test('Currents -> Story -> Currents round trip merges edits and preserves identity, links and content', async () => {
    const { context, page, errors } = await openSeededCharacter();
    const exported = await storyExportEnvelope(page);

    // Story side: import, edit Ana's notes, then hollow-export back.
    const hollow = storyHollowEnvelope(exported, envelope => {
        const ana = envelope.data.characters.find(character => character.externalIds.currents === 'ana');
        ana.notes = 'edited inside story';
        ana.eyes = 'green';
    });

    await importStoryFile(page, hollowFile(hollow));
    await page.waitForFunction(() => document.body.innerText.includes('Story merge complete'));

    // Nothing created or duplicated; Ana matched by her stored external ID.
    assert.equal(await page.evaluate(() => window.getCharacters().length), 3);
    const after = await page.evaluate(() => {
        const ana = window.masterData.data.characters.find(character => character.id === 'ana');
        return {
            notes: ana.notes,
            appearance: ana.appearance,
            storyId: ana.externalIds && ana.externalIds.storyOrganiser,
            wealth: ana.wealth,
            edge: (window.masterData.data.parentChildEdges || [])
                .find(candidate => candidate.childId === 'cy') || null,
            relationship: (window.masterData.data.relationships || [])
                .find(candidate => candidate.id === 'rel-1') || null
        };
    });
    assert.equal(after.notes, 'edited inside story', 'matched character receives supported field updates');
    assert.equal(after.appearance && after.appearance.eyes, 'green');
    assert.equal(after.storyId, 'story-ana', 'Story character ID is stored on the canonical character');
    assert.equal(after.wealth, 100, 'Currents-only fields are retained');

    assert.ok(after.edge, 'family edge survives the round trip');
    assert.equal(after.edge.parentId, 'ana');
    assert.equal(after.edge.parentType, 'biological');
    assert.equal(after.edge.notes, 'seeded edge');

    assert.ok(after.relationship, 'social relationship is untouched by the merge');
    assert.deepEqual(after.relationship.attributes, ['married']);

    // Imported data persists after reload.
    await page.reload();
    const persisted = await page.evaluate(() => {
        const ana = window.masterData.data.characters.find(character => character.id === 'ana');
        return {
            notes: ana.notes,
            storyId: ana.externalIds && ana.externalIds.storyOrganiser,
            eyes: ana.appearance && ana.appearance.eyes,
            characters: window.masterData.data.characters.length,
            edges: (window.masterData.data.parentChildEdges || []).length
        };
    });
    assert.equal(persisted.notes, 'edited inside story');
    assert.equal(persisted.storyId, 'story-ana');
    assert.equal(persisted.eyes, 'green');
    assert.equal(persisted.characters, 3);
    assert.equal(persisted.edges, 1);

    assert.deepEqual(errors, []);
    await context.close();
});

test('Story import creates new characters and family links from a pure hollow payload, and they persist', async () => {
    const { context, page, errors } = await openSeededCharacter();

    // No externalIds.currents: Ana matches by unique name, Dora is brand new.
    const hollow = {
        format: 'hollow-blades',
        formatVersion: 1,
        exportedAt: new Date().toISOString(),
        application: { name: 'Story Organiser', version: '1' },
        data: {
            characters: [
                { id: 'hollow-ana', firstName: 'Ana', lastName: 'Test', gender: 'female',
                    birthYear: 1, deceased: false, notes: 'matched by name' },
                { id: 'hollow-dora', firstName: 'Dora', lastName: 'Newcomer', gender: 'female',
                    birthYear: 12, deceased: false },
                { id: 'hollow-ghost', firstName: 'Old', lastName: 'Ancestor', gender: 'male',
                    birthYear: -40, deceased: true, deathYear: -5, deathCause: 'fever' }
            ],
            parentChildEdges: [
                { id: 'hollow-edge-1', parentId: 'hollow-ana', childId: 'hollow-dora',
                    parentType: 'biological', parentRole: 'mother', startYear: 12,
                    endYear: null, status: 'ongoing', notes: 'hollow link' },
                { id: 'hollow-edge-2', parentId: 'hollow-ghost', childId: 'hollow-ana',
                    parentType: 'biological', parentRole: 'father', startYear: -39,
                    endYear: -5, status: 'ended', notes: '' }
            ],
            teams: []
        }
    };

    await importStoryFile(page, hollowFile(hollow));
    const toast = await page.waitForFunction(() => {
        const match = document.body.innerText.match(/Story merge complete:([^\n]*)/);
        return match ? match[1] : null;
    });
    assert.match(await toast.jsonValue(), /2 new characters/, 'Dora and the deceased ancestor are created');
    assert.match(await toast.jsonValue(), /1 matched/, 'Ana matches by unique name');

    assert.equal(await page.evaluate(() => window.getCharacters().length), 5);
    const after = await page.evaluate(() => {
        const byStory = id => window.masterData.data.characters.find(
            character => character.externalIds && character.externalIds.storyOrganiser === id);
        return {
            dora: byStory('hollow-dora'),
            ghost: byStory('hollow-ghost'),
            ana: window.masterData.data.characters.find(character => character.id === 'ana'),
            edges: window.masterData.data.parentChildEdges || []
        };
    });
    assert.ok(after.dora, 'new character was created');
    assert.equal(after.dora.name, 'Dora');
    assert.equal(after.dora.surname, 'Newcomer');
    assert.equal(after.dora.birthYear, 12);
    assert.ok(after.ghost, 'deceased character was created');
    assert.equal(after.ghost.isDeceased, true);
    assert.equal(after.ghost.birthYear, -40, 'BCE birth years are kept');
    assert.equal(after.ghost.deathYear, -5);
    assert.equal(after.ana.notes, 'matched by name', 'name-matched character is updated, not duplicated');

    const doraEdge = after.edges.find(edge =>
        edge.parentId === 'ana' && after.dora && edge.childId === after.dora.id);
    assert.ok(doraEdge, 'hollow family edge was mapped onto Currents IDs');
    assert.equal(doraEdge.parentType, 'biological');

    await page.reload();
    const persisted = await page.evaluate(() => ({
        characters: window.masterData.data.characters.length,
        edges: (window.masterData.data.parentChildEdges || []).length,
        dora: window.masterData.data.characters.some(character =>
            character.externalIds && character.externalIds.storyOrganiser === 'hollow-dora')
    }));
    assert.equal(persisted.characters, 5);
    assert.equal(persisted.edges, 3, 'seeded edge plus both imported links survive reload');
    assert.equal(persisted.dora, true);

    assert.deepEqual(errors, []);
    await context.close();
});

test('Malformed and incompatible story files are rejected without changing data', async () => {
    const { context, page, errors } = await openSeededCharacter();

    const before = await page.evaluate(() => JSON.stringify({
        characters: window.masterData.data.characters,
        edges: window.masterData.data.parentChildEdges,
        relationships: window.masterData.data.relationships
    }));

    // Not JSON at all.
    await importStoryFile(page, {
        name: 'invalid-story.json', mimeType: 'application/json', buffer: Buffer.from('{')
    });
    await page.waitForFunction(() => document.body.innerText.includes('Story import failed'));
    assert.match(await page.locator('body').innerText(), /not valid JSON/);

    // Valid JSON, wrong envelope shape (missing parentChildEdges).
    await importStoryFile(page, hollowFile({
        format: 'hollow-blades', formatVersion: 1, data: { characters: [], teams: [] }
    }));
    await page.waitForFunction(() => document.body.innerText.includes('Choose a Story Organiser Hollow export'));

    // Currents' own master envelope is not a Story Organiser hollow export.
    await importStoryFile(page, hollowFile({
        type: 'master', version: '2.0', data: { characters: [], parentChildEdges: [], relationships: [] }
    }));
    await page.waitForFunction(() => document.body.innerText.includes('Choose a Story Organiser Hollow export'));

    // A hollow payload with an ambiguous duplicate name must skip that
    // character instead of guessing.
    await importStoryFile(page, hollowFile({
        format: 'hollow-blades', formatVersion: 1,
        data: {
            characters: [
                { id: 'dup-a', firstName: 'Cy', lastName: 'Test', gender: 'female', birthYear: 3, deceased: false },
                { id: 'dup-b', firstName: 'Cy', lastName: 'Test', gender: 'male', birthYear: 4, deceased: false }
            ],
            parentChildEdges: [], teams: []
        }
    }));
    await page.waitForFunction(() => document.body.innerText.includes('Story merge complete'));
    assert.match(await page.locator('body').innerText(), /duplicate name is ambiguous/);
    assert.equal(await page.evaluate(() => window.getCharacters().length), 3,
        'ambiguous characters are skipped, not created');

    const unchanged = await page.evaluate(() => JSON.stringify({
        characters: window.masterData.data.characters,
        edges: window.masterData.data.parentChildEdges,
        relationships: window.masterData.data.relationships
    }));
    assert.equal(unchanged, before, 'rejected imports must not change any data');

    assert.deepEqual(errors, []);
    await context.close();
});
