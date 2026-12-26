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

test('Events Manager loads the Disasters and Educational renderers', () => {
    assert.match(html, /js\/tabs\/events-disaster-tab\.js/);
    assert.match(html, /js\/tabs\/events-educational-tab\.js/);
    assert.doesNotMatch(html, /events-disasters-tab\.js does not exist|No plural disaster renderer/i);
    assert.doesNotMatch(html, /<!-- Future facet tabs land here as they are built:[\s\S]*?<!--/);
    assert.match(bootstrap, /'educational'/);
    assert.doesNotMatch(bootstrap, /Educational events are not available/);
});
