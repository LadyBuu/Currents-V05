'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('Culture Manager sidebar supports searching culture metadata', () => {
    const html = read('CultureManager.html');
    const bootstrap = read('js/culture/culture-manager-bootstrap.js');
    const list = read('js/culture/culture-ui-list.js');
    const docs = read('docs/modules/culture/culture-docs.txt');

    assert.match(html, /id="cultureListSearch"/);
    assert.match(bootstrap, /cultureSearch: ''/);
    assert.match(bootstrap, /search: _state\.cultureSearch/);
    assert.match(bootstrap, /_els\.cultureSearch, 'input'/);
    assert.match(list, /options\.search/);
    assert.match(list, /row\.locations/);
    assert.match(list, /row\.religions/);
    assert.match(list, /e\.key !== 'Enter' && e\.key !== ' '/);
    assert.match(docs, /CULTURE MANAGER SIDEBAR SEARCH/);
});
