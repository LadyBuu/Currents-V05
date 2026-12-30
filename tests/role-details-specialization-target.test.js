'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const source = fs.readFileSync(
    path.join(__dirname, '..', 'js/tabs/role-details-tab.js'),
    'utf8'
);

test('specialization edit opens the canonical editor for the currently rendered role', () => {
    const branch = source.match(
        /if \(action === 'edit-specializations'\) \{([\s\S]*?)\n\s*\}/
    );
    assert.ok(branch, 'specialization edit action handler exists');
    assert.match(
        branch[1],
        /_openEditModal\(currentRole\.id, currentCallbacks\.onRerender\)/,
        'the action must use the live role and callback context, not the initial render closure'
    );
    assert.doesNotMatch(branch[1], /_openEditModal\(role\.id, callbacks\.onRerender\)/);
});
