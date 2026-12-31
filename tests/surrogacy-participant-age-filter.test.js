const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('surrogacy participant picker excludes known ages below thirteen', () => {
  const source = fs.readFileSync('js/tabs/events-surrogacy-tab.js', 'utf8');
  assert.match(source, /if \(age !== null && age < 13\) continue/);
  assert.match(source, /currentYear - c\.birthYear/);
});
