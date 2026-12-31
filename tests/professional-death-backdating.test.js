'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function extractFunction(source, name) {
    const start = source.indexOf('    function ' + name + '(');
    assert.notEqual(start, -1, 'function ' + name + ' exists');
    const brace = source.indexOf('{', start);
    let depth = 0;
    let quote = null;
    let escaped = false;
    for (let i = brace; i < source.length; i++) {
        const ch = source[i];
        if (quote) {
            if (escaped) escaped = false;
            else if (ch === '\\\\') escaped = true;
            else if (ch === quote) quote = null;
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
        if (ch === '{') depth++;
        if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
    }
    throw new Error('Unclosed function: ' + name);
}

const source = fs.readFileSync(
    path.join(__dirname, '..', 'js', 'relationships', 'relationship-integrations.js'),
    'utf8'
);
function load(record) {
    const calls = [];
    const context = {
        STATUS: { ONGOING: 'ongoing' },
        RC: {
            update: (id, patch) => {
                calls.push({ id, patch });
                return { success: true };
            }
        },
        Object,
        Number
    };
    vm.runInNewContext(
        extractFunction(source, 'backdateDeathEndedRelationship') +
        '\nthis.backdate = backdateDeathEndedRelationship;',
        context
    );
    return { result: context.backdate(record, 1920), calls };
}

test('earlier death backdates a professional edge that ended later', () => {
    const metadata = { roleId: 'smith', notes: 'preserve me', endReason: 'death_of_participant' };
    const record = {
        id: 'edge-1', status: 'ended', startYear: '1900', endYear: '1930', metadata
    };
    const harness = load(record);

    assert.equal(harness.result.success, true);
    assert.equal(harness.calls.length, 1);
    assert.equal(harness.calls[0].id, 'edge-1');
    assert.equal(harness.calls[0].patch.endYear, 1920);
    assert.equal(harness.calls[0].patch.metadata.endReason, 'death_of_participant');
    assert.equal(harness.calls[0].patch.metadata.roleId, 'smith');
    assert.equal(harness.calls[0].patch.metadata.notes, 'preserve me');
    assert.equal(record.endYear, '1930');
});

test('professional edge backdating refuses unknown or already-ended chronology', () => {
    const cases = [
        { id: 'unknown-start', status: 'ended', endYear: 1930 },
        { id: 'unknown-end', status: 'ended', startYear: 1900 },
        { id: 'ended-before-death', status: 'ended', startYear: 1900, endYear: 1918 },
        { id: 'starts-after-death', status: 'ended', startYear: 1925, endYear: 1930 },
        { id: 'still-active', status: 'ongoing', startYear: 1900, endYear: null }
    ];
    cases.forEach(record => {
        const harness = load(record);
        assert.equal(harness.result.success, false, record.id);
        assert.equal(harness.calls.length, 0, record.id);
    });
});

test('professional edge backdating preserves terminal status and requires a whole death year', () => {
    const record = { id: 'edge-2', status: 'completed', startYear: 1900, endYear: 1930, metadata: { endReason: 'death_of_participant' } };
    const harness = load(record);
    assert.equal(harness.result.success, true);
    assert.equal(harness.calls[0].patch.status, undefined);
    assert.equal(harness.calls[0].patch.endYear, 1920);

    const context = {
        STATUS: { ONGOING: 'ongoing' },
        RC: { update: () => { throw new Error('must not update'); } },
        Object, Number
    };
    vm.runInNewContext(
        extractFunction(source, 'backdateDeathEndedRelationship') +
        '\nthis.backdate = backdateDeathEndedRelationship;',
        context
    );
    assert.equal(context.backdate(record, 1920.5).success, false);
});


test('death backdating does not rewrite a relationship ended for another reason', () => {
    const record = {
        id: 'user-ended', status: 'ended', startYear: 1900, endYear: 1930,
        metadata: { endReason: 'resigned' }
    };
    const harness = load(record);
    assert.equal(harness.result.success, false);
    assert.equal(harness.result.code, 'EDGE_NOT_DEATH_ENDED');
    assert.equal(harness.calls.length, 0);
});
