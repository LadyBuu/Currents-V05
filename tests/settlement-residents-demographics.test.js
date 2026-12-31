const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('settlement residents expose age and gender marker', () => {
  const source = fs.readFileSync('js/tabs/settlement-residents-tab.js', 'utf8');
  assert.match(source, /age: age/);
  assert.match(source, /window\.getGenderIcon\(rows\[i\]\.gender\)/);
  assert.match(source, /'Age unknown'/);
});
