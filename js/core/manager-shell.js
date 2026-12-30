/**
 * manager-shell.js — makes every page's header and tab row behave the same.
 *
 * LOCATION: js/core/manager-shell.js
 *
 * Works on the existing markup, so buttons keep their ids and listeners.
 */
(function () {
    'use strict';

    var BARS = '.topbar, .matchmaker-topbar';
    var TABS = '.manager-subtabs, .panel-tabs, .tab-strip, .mm-tabs';
    // For tab rows written without icons.
    var TAB_ICONS = {
        details: 'BOOK', hierarchy: 'FAMILY_TREE', population: 'PERSON', movement: 'TIMELINE',
        leadership: 'CROWN', 'data-audit': 'DIAGNOSTICS', 'data-wipe': 'TRASH',
        romance: 'HEART', friendship: 'FRIENDSHIP', polygamy: 'MARRIAGE',
        heartbreak: 'HEART_OUTLINE',
        overview: 'HOME', economy: 'RANK', features: 'STAR_4', roles: 'ROLES',
        locationtypes: 'LOCATION', governmenttypes: 'SOVEREIGN', ranks: 'RANK', categories: 'RANK_ASSIGNMENT',
        industry: 'GEAR', residence: 'HOUSEHOLD', education: 'BOOK',
        religion: 'STAR_4', crime: 'SHIELD', history: 'TIMELINE'
    };
    var ICON_ALIASES = {
        house: 'HOME', wallet: 'RANK', sparkles: 'STAR_4', users: 'ROLES',
        factory: 'GEAR', 'graduation-cap': 'BOOK', church: 'STAR_4',
        'shield-alert': 'SHIELD', history: 'TIMELINE', COIN: 'RANK'
    };

    function arrangeBar(bar) {
        if (bar.querySelector(':scope > .topbar-actions')) return;
        var title = bar.querySelector(':scope > .title, :scope > h1, :scope > .brand');
        if (!title) return;
        var menu = bar.querySelector(':scope > .burger-menu, :scope > #menuToggle');
        var back = bar.querySelector('#dashboardBtn');
        var fixed = [menu, back, title].filter(Boolean);

        var actions = document.createElement('div');
        actions.className = 'topbar-actions';
        Array.prototype.slice.call(bar.children).forEach(function (child) {
            if (fixed.indexOf(child) === -1) actions.appendChild(child);
        });
        // Same order everywhere: menu, back, page name, then the buttons.
        fixed.forEach(function (el) { bar.appendChild(el); });
        bar.appendChild(actions);
    }

    /** Wraps loose words in a span so narrow screens can hide them. */
    function wrapWords(el) {
        Array.prototype.slice.call(el.childNodes).forEach(function (node) {
            if (node.nodeType !== 3) return;
            var match = node.textContent.match(/^(\s*[⤒⤓]?\s*)(.*\S)\s*$/);
            if (!match) return;
            var span = document.createElement('span');
            span.className = 'shell-label';
            span.textContent = match[2];
            node.textContent = match[1];
            node.parentNode.insertBefore(span, node.nextSibling);
        });
    }

    function arrangeTabs(strip) {
        strip.classList.add('shell-tabs');
        Array.prototype.forEach.call(strip.querySelectorAll(':scope > button'), function (button) {
            var name = button.textContent.trim().replace(/\s+/g, ' ');
            if (name && !button.title) button.title = name;
            if (name && !button.getAttribute('aria-label')) button.setAttribute('aria-label', name);

            wrapWords(button);
            var icon = button.querySelector('[data-icon], .tab-icon, .manager-subtab-icon, svg');
            var wanted = (icon && icon.getAttribute('data-icon')) || TAB_ICONS[button.getAttribute('data-tab')];
            var drawn = icon && (icon.tagName.toLowerCase() === 'svg' || icon.textContent.trim() || icon.querySelector('svg'));
            if (!drawn) {
                if (!icon) {
                    icon = document.createElement('span');
                    icon.setAttribute('aria-hidden', 'true');
                    button.insertBefore(icon, button.firstChild);
                }
                var icons = window.Icons || {};
                var iconKey = ICON_ALIASES[wanted] || String(wanted || '').replace(/[\s-]+/g, '_').toUpperCase();
                icon.innerHTML = icons[wanted] || icons[iconKey] || icons.CIRCLE_DOT || '•';
            }
            Array.prototype.forEach.call(button.children, function (child) {
                if (child === icon || child.contains(icon)) child.setAttribute('data-shell-icon', '');
                else child.classList.add('shell-label');
            });
        });
    }

    // Keep every manager's burger button accessibility state in sync with
    // the drawer class toggled by its existing page-specific controller.
    function syncDrawerAccessibility() {
        Array.prototype.forEach.call(
            document.querySelectorAll('.burger-menu, #menuToggle'),
            function (button) {
                var drawerId = button.getAttribute('aria-controls');
                var drawer = drawerId ? document.getElementById(drawerId) : null;
                if (!drawer) {
                    drawer = document.querySelector(
                        '.app-layout > .sidebar, .world-app > #locationsSidebar, .world-app > #characterSidebar'
                    );
                }
                if (!drawer || !drawer.id) return;

                button.setAttribute('aria-controls', drawer.id);
                var overlay = document.getElementById('sidebarOverlay');

                function sync() {
                    var isOpen = drawer.classList.contains('visible');
                    button.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
                    if (overlay) overlay.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
                }

                sync();
                var observer = new MutationObserver(sync);
                observer.observe(drawer, { attributes: true, attributeFilter: ['class'] });
                if (overlay) observer.observe(overlay, { attributes: true, attributeFilter: ['class'] });
            }
        );
    }

    function arrange() {
        Array.prototype.forEach.call(document.querySelectorAll(BARS), function (bar) {
            arrangeBar(bar);
            Array.prototype.forEach.call(bar.querySelectorAll('#importBtn, #exportBtn'), function (button) {
                if (!button.querySelector('.shell-label')) wrapWords(button);
            });
        });
        arrangeAllTabs();
        syncDrawerAccessibility();
        // Matchmaker rebuilds its tab row every time it redraws.
        var app = document.getElementById('matchmakerApp');
        if (app) new MutationObserver(arrangeAllTabs).observe(app, { childList: true });
    }

    function arrangeAllTabs() {
        Array.prototype.forEach.call(document.querySelectorAll(TABS), arrangeTabs);
    }

    // After the pages' own start-up, which fills in button text and tabs.
    if (document.readyState === 'complete') arrange();
    else window.addEventListener('load', arrange);
})();
