'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'EventsManager.html'), 'utf8');
const bootstrap = fs.readFileSync(
    path.join(root, 'js/tabs/events-manager-bootstrap.js'), 'utf8'
);
const queries = fs.readFileSync(path.join(root, 'js/events/events-queries.js'), 'utf8');

test('Events Manager loads the implemented Disasters renderer and documents Educational as unavailable', () => {
    assert.match(html, /js\/tabs\/events-disaster-tab\.js/);
    assert.doesNotMatch(html, /events-disasters-tab\.js does not exist|No plural disaster renderer/i);
    assert.doesNotMatch(html, /<!-- Future facet tabs land here as they are built:[\s\S]*?<!--/);
    assert.match(bootstrap, /Educational remains catalogued[\s\S]*?facet-specific unavailable state/);
});

test('Educational facet stays selectable but uses a specific unavailable explanation', () => {
    assert.match(bootstrap, /'educational'/);
    assert.match(bootstrap, /reason === 'no-renderer' && tabId === 'educational'/);
    assert.match(bootstrap, /Educational events are not available in this build\./);
    assert.match(bootstrap, /Enrollment, graduation, and apprenticeship history are not yet combined/);
    assert.match(queries, /Educational event timeline is not implemented in this build/);
});
