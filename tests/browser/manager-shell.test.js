require('./helpers/world-ready');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const PAGES = [
    'CharacterManager.html', 'CultureManager.html', 'DataManager.html',
    'Diagnostics.html', 'EducationManager.html', 'EventsManager.html',
    'FamilyTree.html', 'GovernmentManager.html', 'HouseholdManager.html',
    'LocationManager.html', 'Matchmaker.html', 'ReligionManager.html',
    'RoleManager.html', 'SettlementManager.html', 'Timeline.html'
];

test('every manager uses the shared two-row header and usable icon-only mobile tabs', async (t) => {
    const server = http.createServer((req, res) => {
        const requested = decodeURIComponent((req.url || '/').split('?')[0]);
        const file = path.resolve(ROOT, '.' + requested);
        if (!file.startsWith(ROOT + path.sep)) {
            res.statusCode = 403;
            return res.end();
        }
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
    await page.route(/fonts\\.(googleapis|gstatic)/, (route) => route.abort());

    for (const name of PAGES) {
        const errors = [];
        page.removeAllListeners('pageerror');
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(`http://127.0.0.1:${server.address().port}/${name}`);
        await page.waitForSelector('.topbar-row--common', { state: 'attached' });
        await page.waitForSelector('.topbar-row--tools', { state: 'attached' });
        const problems = await page.evaluate(() => {
            const out = [];
            const visible = el => !!el && el.getClientRects().length > 0;
            const bar = document.querySelector('.topbar--two-row');
            if (!bar) return ['missing two-row header'];
            const common = bar.querySelector('.topbar-row--common');
            const tools = bar.querySelector('.topbar-row--tools');
            if (!common || !tools) out.push('missing header row');
            for (const row of [common, tools]) {
                if (!row) continue;
                const r = row.getBoundingClientRect();
                if (r.width < 1 || r.height < 1) out.push('header row not visible');
                if (row.scrollWidth > row.clientWidth + 2 && getComputedStyle(row).overflowX === 'hidden') {
                    out.push('header row content clipped');
                }
            }
            const title = common && common.querySelector('.title');
            if (!visible(title)) out.push('missing visible title');
            else {
                const r = title.getBoundingClientRect();
                if (r.right > innerWidth + 1 || r.width < 1) out.push('title clipped');
            }
            const theme = common && common.querySelector('#themeBtn');
            if (!visible(theme)) out.push('theme control missing');
            const toolButtons = tools ? Array.from(tools.querySelectorAll('button')).filter(visible) : [];
            if (!toolButtons.some(b => b.id === 'importBtn')) out.push('import control missing');
            if (!toolButtons.some(b => b.id === 'exportBtn')) out.push('export control missing');
            document.querySelectorAll('.manager-subtabs, .panel-tabs, .tab-strip, .mm-tabs').forEach(strip => {
                if (!visible(strip)) return;
                const tabs = Array.from(strip.querySelectorAll(':scope > button')).filter(visible);
                if (tabs.length && new Set(tabs.map(b => b.offsetTop)).size > 1) out.push('tabs wrap');
                tabs.forEach(button => {
                    const icon = button.querySelector('.manager-subtab-icon, [data-icon], [data-shell-icon], svg');
                    if (!visible(icon)) out.push('tab icon missing: ' + (button.title || button.textContent.trim()));
                    const label = button.querySelector('.manager-subtab-label, .shell-label');
                    if (label && visible(label)) out.push('tab label visible on mobile: ' + button.title);
                    if (!button.getAttribute('aria-label') && !button.title) out.push('tab has no accessible name');
                });
            });
            return out;
        });
        assert.deepEqual(problems, [], name);

        // Exercise the common toolbar actions, not just their presence.
        const controlGeometry = await page.evaluate(() => {
            const year = document.querySelector('.topbar-row--common #setYearBtn');
            const theme = document.querySelector('.topbar-row--common #themeBtn');
            if (!year || !theme) return null;
            const y = year.getBoundingClientRect();
            const t = theme.getBoundingClientRect();
            return { yearRight: y.right, themeLeft: t.left, yearWidth: y.width, themeWidth: t.width };
        });
        assert.ok(controlGeometry && controlGeometry.yearRight <= controlGeometry.themeLeft + 1,
            name + ' year and theme controls overlap: ' + JSON.stringify(controlGeometry));

        await page.locator('#themeBtn').click();
        await page.locator('#themeMenu [data-theme-id]').first().click();
        await page.waitForFunction(() => {
            const menu = document.getElementById('themeMenu');
            return menu && menu.hidden;
        });
        assert.equal(await page.locator('#themeBtn').getAttribute('aria-expanded'), 'false', name + ' theme menu should close after selection');

        await page.locator('#yearInput').fill('777');
        await page.locator('#setYearBtn').click();
        await page.waitForFunction(() => window.masterData && window.masterData.data && Number(window.masterData.data.currentYear) === 777);

        const refresh = page.locator('#refreshBtn');
        if (await refresh.count() && await refresh.isVisible()) {
            await refresh.click();
        }

        const drawerIds = {
            'CharacterManager.html': 'characterSidebar',
            'CultureManager.html': 'cultureSidebar',
            'EducationManager.html': 'locationsSidebar',
            'FamilyTree.html': 'characterSidebar',
            'GovernmentManager.html': 'locationsSidebar',
            'HouseholdManager.html': 'householdSidebar',
            'LocationManager.html': 'locationsSidebar',
            'ReligionManager.html': 'religionSidebar',
            'RoleManager.html': 'roleSidebar',
            'SettlementManager.html': 'locationsSidebar'
        };
        const drawerId = drawerIds[name];
        if (drawerId) {
            const toggle = page.locator('#menuToggle');
            const drawer = page.locator('#' + drawerId);
            const overlay = page.locator('#sidebarOverlay');
            assert.equal(await toggle.count(), 1, name + ' menu toggle missing');
            assert.equal(await drawer.count(), 1, name + ' drawer missing');
            assert.equal(await overlay.count(), 1, name + ' drawer overlay missing');

            await toggle.click();
            await page.waitForFunction(id => {
                const element = document.getElementById(id);
                return element && element.classList.contains('visible')
                    && getComputedStyle(element).transform === 'matrix(1, 0, 0, 1, 0, 0)';
            }, drawerId);
            assert.equal(await overlay.evaluate(element => element.classList.contains('active')), true, name + ' overlay did not open');
            assert.equal(await toggle.getAttribute('aria-expanded'), 'true', name + ' menu toggle did not expose expanded state');
            const mobileGeometry = await drawer.evaluate(element => {
                const rect = element.getBoundingClientRect();
                const style = getComputedStyle(element);
                const backdrop = getComputedStyle(document.getElementById('sidebarOverlay'));
                return {
                    position: style.position, width: rect.width, left: rect.left,
                    zIndex: style.zIndex, backdropPosition: backdrop.position,
                    backdropZIndex: backdrop.zIndex
                };
            });
            assert.equal(mobileGeometry.position, 'fixed', name + ' drawer must be viewport-fixed on mobile');
            assert.ok(mobileGeometry.width > 0 && mobileGeometry.width <= 280.5,
                name + ' drawer width is outside the shared mobile limit: ' + JSON.stringify(mobileGeometry));
            assert.ok(Math.abs(mobileGeometry.left) <= 1, name + ' drawer is not aligned to the viewport edge');
            assert.equal(mobileGeometry.zIndex, '1000', name + ' drawer stacking order changed');
            assert.equal(mobileGeometry.backdropPosition, 'fixed', name + ' backdrop must be viewport-fixed');
            assert.equal(mobileGeometry.backdropZIndex, '999', name + ' backdrop stacking order changed');

            await overlay.click({ position: { x: 320, y: 360 } });
            await page.waitForFunction(id => {
                const element = document.getElementById(id);
                return element && !element.classList.contains('visible');
            }, drawerId);
            assert.equal(await overlay.evaluate(element => element.classList.contains('active')), false, name + ' overlay did not close');
            assert.equal(await toggle.getAttribute('aria-expanded'), 'false', name + ' menu toggle did not reset expanded state');

            await page.setViewportSize({ width: 768, height: 740 });
            await toggle.click();
            await page.waitForFunction(id => {
                const element = document.getElementById(id);
                return element && element.classList.contains('visible')
                    && getComputedStyle(element).transform === 'matrix(1, 0, 0, 1, 0, 0)';
            }, drawerId);
            const boundaryWidth = await drawer.evaluate(element => element.getBoundingClientRect().width);
            assert.ok(boundaryWidth > 0 && boundaryWidth <= 280.5,
                name + ' drawer width failed at the 768px mobile breakpoint: ' + boundaryWidth);
            await overlay.click({ position: { x: 700, y: 360 } });
            await page.waitForFunction(id => {
                const element = document.getElementById(id);
                return element && !element.classList.contains('visible');
            }, drawerId);

            await page.setViewportSize({ width: 1024, height: 740 });
            const desktopPosition = await drawer.evaluate(element => getComputedStyle(element).position);
            assert.notEqual(desktopPosition, 'fixed', name + ' drawer should return to normal layout on desktop');
            await page.setViewportSize({ width: 360, height: 740 });
        }

        assert.deepEqual(errors, [], name + ' uncaught errors: ' + errors.join(' | '));
    }
});
