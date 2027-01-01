'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');


test('world boot initializes storage before loading deferred domain scripts', async () => {
    const events = [];
    const placeholder = {
        getAttribute(name) { return name === 'src' ? 'js/domain-module.js' : null; },
        replaceWith(script) {
            events.push('domain-script');
            setTimeout(() => script.onload && script.onload(), 0);
        }
    };
    const document = {
        readyState: 'loading',
        body: { appendChild() {} },
        querySelectorAll(selector) {
            return selector === 'script[type="text/world"]' ? [placeholder] : [];
        },
        createElement(tag) {
            return {
                tagName: tag,
                style: {},
                attributes: {},
                setAttribute(name, value) { this.attributes[name] = value; }
            };
        },
        addEventListener() {}
    };
    const window = {
        addEventListener() {},
        initializeStorage() {
            events.push('storage');
            return { ok: true, source: 'storage' };
        },
        WorldStore: {
            onError() {},
            prepare() {
                events.push('prepare');
                return Promise.resolve();
            }
        }
    };
    const source = fs.readFileSync('js/core/world-boot.js', 'utf8');
    vm.runInNewContext(source, {
        window,
        document,
        console: { error() {} },
        Promise,
        Event,
        setTimeout
    });

    await new Promise(resolve => setTimeout(resolve, 15));

    assert.equal(window.worldReady, true);
    assert.deepEqual(events, ['prepare', 'storage', 'domain-script']);
});

test('world boot does not load domain scripts when storage initialization fails', async () => {
    let domainScriptsLoaded = 0;
    const alerts = [];
    const placeholder = {
        getAttribute(name) { return name === 'src' ? 'js/domain-module.js' : null; },
        replaceWith() { domainScriptsLoaded++; }
    };
    const document = {
        readyState: 'loading',
        body: { appendChild(element) { alerts.push(element); } },
        querySelectorAll(selector) {
            return selector === 'script[type="text/world"]' ? [placeholder] : [];
        },
        createElement(tag) {
            return {
                tagName: tag,
                style: {},
                attributes: {},
                setAttribute(name, value) { this.attributes[name] = value; }
            };
        },
        addEventListener() {}
    };
    const window = {
        addEventListener() {},
        initializeStorage() { return { ok: false, error: 'corrupt' }; },
        WorldStore: {
            onError() {},
            prepare() { return Promise.resolve(); }
        }
    };
    const source = fs.readFileSync('js/core/world-boot.js', 'utf8');
    vm.runInNewContext(source, {
        window,
        document,
        console: { error() {} },
        Promise,
        Event,
        setTimeout
    });

    await new Promise(resolve => setTimeout(resolve, 15));

    assert.equal(window.worldReady, undefined);
    assert.equal(domainScriptsLoaded, 0);
    assert.equal(alerts.length, 1);
    assert.match(alerts[0].textContent, /Storage initialization failed: corrupt/);
});

test('world boot fails visibly when a required deferred script cannot load', async () => {
    const alerts = [];
    const placeholder = {
        getAttribute(name) { return name === 'src' ? 'js/missing-required-module.js' : null; },
        replaceWith(script) {
            setTimeout(() => script.onerror && script.onerror(new Error('404')), 0);
        }
    };
    const document = {
        readyState: 'loading',
        body: { appendChild(element) { alerts.push(element); } },
        querySelectorAll(selector) {
            return selector === 'script[type="text/world"]' ? [placeholder] : [];
        },
        createElement(tag) {
            return {
                tagName: tag,
                style: {},
                attributes: {},
                setAttribute(name, value) { this.attributes[name] = value; }
            };
        },
        addEventListener() {}
    };
    const window = {
        addEventListener() {},
        initializeStorage() { return { ok: true }; },
        WorldStore: {
            onError() {},
            prepare() { return Promise.resolve(); }
        }
    };
    const source = fs.readFileSync('js/core/world-boot.js', 'utf8');
    vm.runInNewContext(source, {
        window,
        document,
        console: { error() {} },
        Promise,
        Event,
        setTimeout
    });

    await new Promise(resolve => setTimeout(resolve, 15));

    assert.equal(window.worldReady, undefined);
    assert.equal(alerts.length, 1);
    assert.match(alerts[0].textContent, /saved world could not be opened/i);
    assert.match(alerts[0].textContent, /Failed to load required world script/);
});
