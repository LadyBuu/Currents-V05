const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const PAGES = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html') && !/^(GENERIC|index)/.test(f));

test('every page has a one-row header with its full name, and icon tabs, on a phone', async (t) => {
    const server = http.createServer((req, res) => {
        const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
        fs.readFile(file, (err, body) => {
            if (err) { res.statusCode = 404; return res.end(); }
            res.setHeader('content-type', TYPES[path.extname(file)] || 'text/plain');
            res.end(body);
        });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const browser = await chromium.launch(process.env.CHROMIUM_PATH
        ? { executablePath: process.env.CHROMIUM_PATH } : {});
    t.after(async () => { await browser.close(); server.close(); });
    const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
    await page.route(/fonts\.(googleapis|gstatic)/, (route) => route.abort());

    for (const name of PAGES) {
        await page.goto(`http://127.0.0.1:${server.address().port}/${name}`);
        await page.waitForSelector('.topbar-actions', { state: 'attached' });
        const problems = await page.evaluate(() => {
            const out = [];
            const shown = (el) => el.getClientRects().length > 0;
            const bar = document.querySelector('.topbar, .matchmaker-topbar');
            const title = bar.querySelector(':scope > .title, :scope > h1, :scope > .brand');
            const box = title.getBoundingClientRect();
            if (title.scrollWidth > title.clientWidth + 1 || box.right > innerWidth) out.push('name cut off');
            const middles = Array.from(bar.children).filter(shown)
                .map((el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; });
            if (Math.max(...middles) - Math.min(...middles) > 6) out.push('header wraps');
            document.querySelectorAll('.shell-tabs').forEach((strip) => {
                const tabs = Array.from(strip.children).filter(shown);
                if (new Set(tabs.map((b) => b.offsetTop)).size > 1) out.push('tabs wrap');
                tabs.forEach((b) => {
                    const icon = b.querySelector('[data-shell-icon]');
                    if (!icon || !shown(icon) || !icon.innerHTML.trim()) out.push('tab without icon: ' + b.title);
                    if (Array.from(b.querySelectorAll('.shell-label')).some(shown)) out.push('tab shows words: ' + b.title);
                });
            });
            return out;
        });
        assert.deepEqual(problems, [], name);
    }
});
