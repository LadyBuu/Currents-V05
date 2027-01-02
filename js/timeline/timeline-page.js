/**
 * timeline-page.js — the Timeline screen: filtered events, and one person's year.
 *
 * LOCATION: js/timeline/timeline-page.js
 */
(function () {
    'use strict';

    var FILTER_KEY = 'timeline_filters';
    var PAGE = 150;
    var ICONS = {
        life: 'STAR_4', romance: 'HEART', family: 'ADOPTION', social: 'FRIENDSHIP', work: 'GEAR',
        office: 'CROWN', education: 'BOOK', move: 'LOCATION', disaster: 'WARNING', crime: 'SHIELD'
    };

    var history = null;
    var places = null;
    var sidebar = null;
    var state = { view: 'events', personId: null, year: null, shown: PAGE, filters: blankFilters() };

    function $(id) { return document.getElementById(id); }
    function el(tag, attrs, text) {
        var node = document.createElement(tag);
        Object.keys(attrs || {}).forEach(function (key) { node.setAttribute(key, attrs[key]); });
        if (text !== undefined) node.textContent = text;
        return node;
    }
    function add(parent) {
        Array.prototype.slice.call(arguments, 1).forEach(function (child) { if (child) parent.appendChild(child); });
        return parent;
    }
    function icon(name, className) {
        var node = el('span', { 'class': className || 'tl-icon', 'aria-hidden': 'true' });
        node.innerHTML = (window.Icons || {})[name] || '•';
        return node;
    }
    function worldData() { return (window.masterData && window.masterData.data) || {}; }
    function currentYear() {
        var year = typeof window.getCurrentYear === 'function' ? window.getCurrentYear() : worldData().currentYear;
        return typeof year === 'number' && isFinite(year) ? year : 1;
    }
    function blankFilters() { return { hidden: [], placeId: '', search: '', from: '', to: '', order: 'desc' }; }

    // Browser storage is only a convenience here.
    function saveFilters() {
        try { localStorage.setItem(FILTER_KEY, JSON.stringify(state.filters)); } catch (e) { /* blocked */ }
    }
    function loadFilters() {
        var filters = blankFilters();
        try {
            var saved = JSON.parse(localStorage.getItem(FILTER_KEY));
            if (saved && typeof saved === 'object') {
                Object.keys(filters).forEach(function (key) {
                    if (typeof saved[key] === typeof filters[key]) filters[key] = saved[key];
                });
                if (!Array.isArray(filters.hidden)) filters.hidden = [];
            }
        } catch (e) { /* blocked or unreadable */ }
        filters.search = '';
        return filters;
    }

    // ------------------------------------------------------------------ events

    function criteria(ignoreCategories) {
        var f = state.filters;
        var year = function (value) { return value === '' || isNaN(Number(value)) ? null : Number(value); };
        return {
            hidden: ignoreCategories ? [] : f.hidden, placeId: f.placeId, search: f.search,
            from: year(f.from), to: year(f.to), characterId: state.personId
        };
    }

    function renderChips() {
        var counts = {};
        history.filter(criteria(true)).forEach(function (e) { counts[e.category] = (counts[e.category] || 0) + 1; });
        var box = $('categoryChips');
        box.textContent = '';
        history.categories.forEach(function (pair) {
            var on = state.filters.hidden.indexOf(pair[0]) === -1;
            var chip = el('button', { type: 'button', 'class': 'tl-chip', 'data-category': pair[0], 'aria-pressed': String(on) });
            add(chip, icon(ICONS[pair[0]]), el('span', {}, pair[1]), el('span', { 'class': 'tl-chip-count' }, String(counts[pair[0]] || 0)));
            box.appendChild(chip);
        });
        add(box, el('button', { type: 'button', 'class': 'tl-link', 'data-all': 'show' }, 'All'),
            el('button', { type: 'button', 'class': 'tl-link', 'data-all': 'hide' }, 'None'));
    }

    function personButton(id, year, label) {
        return el('button', { type: 'button', 'class': 'tl-person', 'data-person': id, 'data-year': String(year) },
            label || history.personAt(id, year).name);
    }

    function eventRow(e) {
        var row = el('li', { 'class': 'tl-event tl-event--' + e.category });
        var body = el('div', { 'class': 'tl-event-body' });
        add(body, el('p', { 'class': 'tl-event-title' }, e.title));
        var where = history.placePath(e.locationId)[0];
        var meta = [e.description, where && e.description.indexOf(where) === -1 && e.title.indexOf(where) === -1 ? where : '']
            .filter(Boolean).join(' · ');
        if (meta) add(body, el('p', { 'class': 'tl-event-meta' }, meta));
        if (e.characterIds.length) {
            var who = el('div', { 'class': 'tl-people' });
            e.characterIds.forEach(function (id) { who.appendChild(personButton(id, e.year)); });
            body.appendChild(who);
        }
        return add(row, icon(ICONS[e.category]), body);
    }

    function renderEvents() {
        renderChips();
        var found = history.filter(criteria(false));
        if (state.filters.order === 'desc') found = found.slice().reverse();

        $('eventCount').textContent = found.length + (found.length === 1 ? ' event' : ' events');
        var chip = $('personChip');
        chip.hidden = !state.personId;
        if (state.personId) {
            chip.textContent = history.personAt(state.personId, currentYear()).name + ' ✕';
            chip.setAttribute('aria-label', 'Stop filtering by this person');
        }

        var list = $('eventList');
        list.textContent = '';
        var year = null, rows = null;
        found.slice(0, state.shown).forEach(function (e) {
            if (e.year !== year) {
                year = e.year;
                rows = el('ul', { 'class': 'tl-events' });
                add(list, add(el('section', { 'class': 'tl-year' }), el('h2', {}, 'Year ' + year), rows));
            }
            rows.appendChild(eventRow(e));
        });
        if (!found.length) {
            list.appendChild(el('p', { 'class': 'tl-empty' }, history.events().length
                ? 'Nothing matches these filters.'
                : 'Nothing has happened yet. Births, moves, relationships and the like appear here as you record them.'));
        }
        $('moreBtn').hidden = found.length <= state.shown;
    }

    function fillFilterInputs() {
        var select = $('placeFilter');
        select.textContent = '';
        select.appendChild(el('option', { value: '' }, 'Anywhere'));
        history.places().forEach(function (p) { select.appendChild(el('option', { value: p.id }, p.label)); });
        select.value = state.filters.placeId;
        if (select.value !== state.filters.placeId) { state.filters.placeId = ''; select.value = ''; }
        $('eventSearch').value = state.filters.search;
        $('fromYear').value = state.filters.from;
        $('toYear').value = state.filters.to;
        $('sortOrder').value = state.filters.order;
    }

    // ------------------------------------------------------------ life in a year

    function card(title, rows) {
        var box = el('section', { 'class': 'tl-card' });
        add(box, el('h3', {}, title));
        rows = rows.filter(Boolean);
        if (!rows.length) add(box, el('p', { 'class': 'tl-none' }, 'Nothing recorded.'));
        rows.forEach(function (row) { box.appendChild(row); });
        return box;
    }
    function fact(label, value) {
        if (value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)) return null;
        var row = el('div', { 'class': 'tl-fact' });
        add(row, el('span', { 'class': 'tl-fact-label' }, label));
        var out = el('span', { 'class': 'tl-fact-value' });
        if (Array.isArray(value)) value.forEach(function (item) { out.appendChild(el('span', { 'class': 'tl-tag' }, item)); });
        else out.textContent = value;
        return add(row, out);
    }
    function group(label, people, year) {
        if (!people.length) return null;
        var row = el('div', { 'class': 'tl-fact' });
        var out = el('span', { 'class': 'tl-fact-value tl-people' });
        people.forEach(function (p) {
            var dead = p.status === 'deceased';
            var extra = [p.note, dead ? '' : (p.age === null ? '' : p.age + 'y')].filter(Boolean).join(', ');
            var button = personButton(p.id, year, p.name + (dead ? ' †' : ''));
            if (extra) button.appendChild(el('small', {}, extra));
            out.appendChild(button);
        });
        return add(row, el('span', { 'class': 'tl-fact-label' }, label), out);
    }

    function yearControls(snap) {
        var bar = el('div', { 'class': 'tl-yearbar' });
        add(bar, el('button', { type: 'button', 'class': 'tl-btn', 'data-step': '-1', 'aria-label': 'Previous year' }, '‹'),
            add(el('label', {}, 'Year '), el('input', { type: 'number', id: 'lifeYear', 'class': 'tl-year-input', min: '-10000', max: '9999', step: '1', value: String(state.year) })),
            el('button', { type: 'button', 'class': 'tl-btn', 'data-step': '1', 'aria-label': 'Next year' }, '›'),
            el('button', { type: 'button', 'class': 'tl-btn', 'data-goto': String(currentYear()) }, 'Now'));
        if (!snap.years.length) return bar;
        var strip = el('div', { 'class': 'tl-jumps', role: 'group', 'aria-label': 'Years when something happened' });
        snap.years.forEach(function (year) {
            strip.appendChild(el('button', { type: 'button', 'class': 'tl-jump', 'data-goto': String(year),
                'aria-pressed': String(year === state.year) }, String(year)));
        });
        return add(el('div'), bar, strip);
    }

    function renderLife() {
        var view = $('lifeView');
        view.textContent = '';
        var snap = state.personId ? history.snapshot(state.personId, state.year) : null;
        if (!snap) {
            view.appendChild(el('p', { 'class': 'tl-empty' }, 'Pick a character from the list to see their life in any year.'));
            return;
        }
        var p = snap.person;
        var line = p.status === 'not_born' ? 'Not born yet (born ' + snap.birthYear + ')'
            : p.status === 'deceased' ? (p.deathYear === null ? 'Deceased (year unrecorded)'
                : 'Died in ' + p.deathYear + (p.age === null ? '' : ', aged ' + p.age))
            : p.status === 'alive' ? 'Alive, aged ' + p.age
            : 'Birth year unknown';
        add(view, add(el('header', { 'class': 'tl-who' }), el('h2', {}, p.name), el('p', {}, line)), yearControls(snap));
        if (p.status === 'not_born') return;

        var year = snap.year;
        var grid = el('div', { 'class': 'tl-grid' });
        var happened = null;
        if (snap.happened.length) {
            happened = el('ul', { 'class': 'tl-events' });
            snap.happened.forEach(function (e) { happened.appendChild(eventRow(e)); });
        }
        add(grid,
            card('In ' + year, [happened]),
            card('Where', [
                fact('Lived in', snap.location.join(' ‹ ')),
                fact('How we know', snap.whereHow),
                fact('Studying', snap.studying),
                fact('Household', snap.household && snap.household.name + (snap.household.head ? ' (head)' : '')),
                fact('Home', snap.homes)
            ]),
            card('Family', [
                group('Parents', snap.parents, year), group('Partners', snap.partners, year),
                group('Children', snap.children, year), group('Siblings', snap.siblings, year)
            ]),
            card('Social', [
                group('Friends', snap.friends, year), group('Rivals', snap.rivals, year),
                group('Training & work', snap.ties, year)
            ]),
            card('Skills & work', [
                fact('Skills', snap.skills.map(function (s) {
                    var extra = [s.level === null ? '' : s.level + '%', s.specs.join(', ')].filter(Boolean).join(' · ');
                    return s.name + (extra ? ' (' + extra + ')' : '');
                })),
                fact('Jobs', snap.jobs), fact('Offices', snap.offices),
                fact('Ranks', snap.ranks), fact('Schooling', snap.schools)
            ]),
            card('Beliefs & character', [
                fact('Religion', snap.religion), fact('Culture', snap.culture),
                fact('Literacy', snap.literate === null ? null : snap.literate ? 'Literate' : 'Not literate'),
                fact('Traits', snap.traits)
            ]));
        view.appendChild(grid);
    }

    // ------------------------------------------------------------------ shell

    function render() {
        if (state.view === 'events') renderEvents();
        else if (state.view === 'life') renderLife();
        else places.render(state.year);
    }

    function showView(view) {
        state.view = view;
        [['events', 'eventsTab', 'eventsView'], ['life', 'lifeTab', 'lifeView'], ['place', 'placeTab', 'placeView']].forEach(function (row) {
            var on = row[0] === view;
            $(row[1]).classList.toggle('active', on);
            $(row[1]).setAttribute('aria-selected', String(on));
            $(row[2]).hidden = !on;
        });
        $('peopleSidebar').hidden = view === 'place';
        $('placeSidebar').hidden = view !== 'place';
        $('sidebarHeading').textContent = view === 'place' ? 'Places' : 'Characters';
        render();
    }

    function selectPerson(id) {
        state.personId = id;
        state.shown = PAGE;
        sidebar.refresh(id);
        closeSidebar();
        render();
    }

    function openLife(id, year) {
        state.personId = id;
        state.year = year;
        sidebar.refresh(id);
        showView('life');
        document.querySelector('.tab-content-wrapper').scrollTop = 0;
    }

    function setLifeYear(year) {
        if (!Number.isInteger(year) || (typeof window.isValidYear === 'function' && !window.isValidYear(year))) return;
        state.year = year;
        render();
    }

    function setPlaceYear(year) {
        if (!Number.isInteger(year) || (typeof window.isValidYear === 'function' && !window.isValidYear(year))) return;
        state.year = year;
        places.setYear(year);
    }

    function closeSidebar() {
        $('characterSidebar').classList.remove('visible');
        $('sidebarOverlay').classList.remove('active');
        $('menuToggle').setAttribute('aria-expanded', 'false');
    }

    function filtersChanged() {
        state.shown = PAGE;
        saveFilters();
        renderEvents();
    }

    function load() {
        history = window.TimelineData.create(worldData());
        places.load(history, worldData());
        if (state.personId && !history.snapshot(state.personId, currentYear())) state.personId = null;
        state.year = currentYear();
        $('yearInput').value = String(state.year);
        fillFilterInputs();
        sidebar.refresh(state.personId);
        render();
    }

    function wireFilters() {
        $('categoryChips').addEventListener('click', function (event) {
            var button = event.target.closest('button');
            if (!button) return;
            var hidden = state.filters.hidden;
            var category = button.getAttribute('data-category');
            if (button.getAttribute('data-all')) {
                state.filters.hidden = button.getAttribute('data-all') === 'show' ? []
                    : history.categories.map(function (c) { return c[0]; });
            } else if (hidden.indexOf(category) === -1) hidden.push(category);
            else hidden.splice(hidden.indexOf(category), 1);
            filtersChanged();
        });
        [['eventSearch', 'search', 'input'], ['placeFilter', 'placeId', 'change'], ['fromYear', 'from', 'input'],
            ['toYear', 'to', 'input'], ['sortOrder', 'order', 'change']].forEach(function (row) {
            $(row[0]).addEventListener(row[2], function () {
                state.filters[row[1]] = $(row[0]).value;
                filtersChanged();
            });
        });
        $('resetFilters').addEventListener('click', function () {
            state.filters = blankFilters();
            state.personId = null;
            sidebar.refresh(null);
            fillFilterInputs();
            filtersChanged();
        });
        $('personChip').addEventListener('click', function () { sidebar.refresh(null); state.personId = null; filtersChanged(); });
        $('moreBtn').addEventListener('click', function () { state.shown += PAGE; renderEvents(); });
    }

    function wireViews() {
        $('eventsTab').addEventListener('click', function () { showView('events'); });
        $('lifeTab').addEventListener('click', function () { showView('life'); });
        document.querySelector('.tab-content-wrapper').addEventListener('click', function (event) {
            var person = event.target.closest('[data-person]');
            if (person) { openLife(person.getAttribute('data-person'), Number(person.getAttribute('data-year'))); return; }
            var step = event.target.closest('[data-step]');
            if (step) {
                var nextYear = state.year + Number(step.getAttribute('data-step'));
                if (state.view === 'place') { setPlaceYear(nextYear); } else { setLifeYear(nextYear); }
                return;
            }
            var jump = event.target.closest('[data-goto]');
            if (jump) {
                var targetYear = Number(jump.getAttribute('data-goto'));
                if (state.view === 'place') { setPlaceYear(targetYear); } else { setLifeYear(targetYear); }
            }
        });
        $('placeTab').addEventListener('click', function () { showView('place'); });
        document.querySelector('.tab-content-wrapper').addEventListener('change', function (event) {
            if (!event.target.classList.contains('tl-year-input')) return;
            var year = event.target.value === '' ? NaN : Number(event.target.value);
            if (!Number.isInteger(year)) return;
            if (event.target.id === 'placeYear') setPlaceYear(year);
            else setLifeYear(year);
        });
    }

    function wireShell() {
        $('menuToggle').addEventListener('click', function () {
            var open = $('characterSidebar').classList.toggle('visible');
            $('sidebarOverlay').classList.toggle('active', open);
            $('menuToggle').setAttribute('aria-expanded', String(open));
        });
        $('sidebarOverlay').addEventListener('click', closeSidebar);
        document.addEventListener('keydown', function (event) { if (event.key === 'Escape') closeSidebar(); });

        function applyYear() {
            var rawYear = $('yearInput').value;
            var year = rawYear === '' ? NaN : Number(rawYear);
            if (!Number.isInteger(year) || (typeof window.isValidYear === 'function' && !window.isValidYear(year))) {
                window.alert('Enter a valid world year (-10000 to 9999).'); return;
            }
            var data = worldData();
            var previousYear = data.currentYear;
            var persisted = false;
            try {
                // time.js owns validation; storage.js owns durable persistence.
                // There is no separate setCurrentYear API in the page's boot graph.
                data.currentYear = year;
                if (typeof window.saveMasterData !== 'function' || window.saveMasterData() !== true) {
                    throw new Error('The year could not be saved. Your previous year was restored.');
                }
                persisted = true;
                load();
            } catch (error) {
                if (!persisted) data.currentYear = previousYear;
                window.alert(error.message || 'Could not change the year.');
            }
        }
        $('setYearBtn').addEventListener('click', applyYear);
        $('yearInput').addEventListener('keydown', function (event) {
            if (event.key === 'Enter') { event.preventDefault(); applyYear(); }
        });
        $('exportBtn').addEventListener('click', function () {
            try { window.exportData(); } catch (error) { window.alert(error.message || 'Export failed.'); }
        });
        $('importBtn').addEventListener('click', function () {
            window.importData().then(load).catch(function (error) {
                if (error && error.message !== 'No file selected') window.alert(error.message || 'Import failed.');
            });
        });

        var themeBtn = $('themeBtn'), themeMenu = $('themeMenu'), switcher = window.ThemeSwitcher;
        if (!switcher) return;
        var openMenu = function (open) {
            themeMenu.hidden = !open;
            themeBtn.setAttribute('aria-expanded', String(open));
        };
        switcher.themes.forEach(function (id) {
            add(themeMenu, add(el('li'), el('button', { type: 'button', role: 'menuitem', 'data-theme-id': id },
                id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, ' '))));
        });
        themeBtn.addEventListener('click', function (event) { event.stopPropagation(); openMenu(themeMenu.hidden); });
        themeMenu.addEventListener('click', function (event) {
            var button = event.target.closest('[data-theme-id]');
            if (!button) return;
            switcher.apply(button.getAttribute('data-theme-id'));
            openMenu(false);
        });
        document.addEventListener('click', function (event) {
            if (!themeMenu.contains(event.target)) openMenu(false);
        });
    }

    function init() {
        state.filters = loadFilters();
        sidebar = window.PeopleSidebar.mount($('peopleSidebar'), { onSelect: selectPerson });
        places = window.TimelinePlaces.create({
            currentYear: currentYear,
            openLife: openLife,
            closeSidebar: closeSidebar,
            openSidebar: function () { $('menuToggle').click(); }
        });
        wireFilters();
        wireViews();
        wireShell();
        load();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
