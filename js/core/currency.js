/* Canonical monetary unit for Still Waters. All monetary values are denominated in G. */
(function (root) {
    'use strict';
    var api = Object.freeze({
        CODE: 'G',
        SYMBOL: 'G',
        DEFAULT: 'G',
        isSupported: function (value) {
            return String(value == null ? '' : value).trim().toUpperCase() === 'G';
        },
        normalize: function (value) {
            return value == null || String(value).trim() === '' ? 'G'
                : (String(value).trim().toUpperCase() === 'G' ? 'G' : null);
        },
        format: function (value, options) {
            var amount = Number(value);
            if (!Number.isFinite(amount)) return '—';
            options = options || {};
            var digits = Number.isInteger(options.maximumFractionDigits)
                ? Math.max(0, Math.min(4, options.maximumFractionDigits)) : 2;
            return 'G' + amount.toLocaleString(undefined, {
                minimumFractionDigits: 0,
                maximumFractionDigits: digits
            });
        }
    });
    root.Currency = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
