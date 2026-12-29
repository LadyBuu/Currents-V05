'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

test('G is the only supported currency and is the default', () => {
    const Currency = require('../js/core/currency.js');
    assert.equal(Currency.CODE, 'G');
    assert.equal(Currency.normalize(undefined), 'G');
    assert.equal(Currency.normalize(''), 'G');
    assert.equal(Currency.normalize('g'), 'G');
    assert.equal(Currency.normalize('EUR'), null);
    assert.equal(Currency.normalize('USD'), null);
    assert.equal(Currency.isSupported('G'), true);
    assert.equal(Currency.isSupported('GBP'), false);
});

test('currency formatting uses G and never a locale currency symbol', () => {
    const Currency = require('../js/core/currency.js');
    assert.equal(Currency.format(1234.5), 'G1,234.5');
    assert.equal(Currency.format(12), 'G12');
    assert.equal(Currency.format(NaN), '—');
});
