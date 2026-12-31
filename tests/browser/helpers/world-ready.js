'use strict';

// Pages run their scripts after the saved world is read (world-boot.js), which
// can be after the browser's load event. Make goto() and reload() wait for it.
const { chromium } = require('playwright');

const ready = () => window.worldReady === true ||
    !document.querySelector('script[src$="world-boot.js"]');

function patchPage(page) {
    if (page.__worldReady) return page;
    page.__worldReady = true;
    for (const name of ['goto', 'reload', 'waitForURL']) {
        const original = page[name].bind(page);
        page[name] = async (...args) => {
            const result = await original(...args);
            await page.waitForFunction(ready);
            return result;
        };
    }
    return page;
}

function patchNewPage(owner) {
    const original = owner.newPage.bind(owner);
    owner.newPage = async (...args) => patchPage(await original(...args));
    return owner;
}

const launch = chromium.launch.bind(chromium);
chromium.launch = async (...args) => {
    const browser = patchNewPage(await launch(...args));
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (...options) => patchNewPage(await newContext(...options));
    return browser;
};
