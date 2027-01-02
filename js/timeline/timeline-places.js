/**
 * timeline-places.js — "A place in a year": who was there, and how they stood.
 *
 * LOCATION: js/timeline/timeline-places.js
 */
(function () {
    'use strict';

    var PAGE = 60;
    var ROMANCE_MIN_AGE = 13;
    var ADULT = 18;
    var TEEN_GAP = 2;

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

    // Under-13s are never paired; anyone under 18 only with someone close in age.
    function agesAllowRomance(a, b) {
        if (a === null || b === null || a < ROMANCE_MIN_AGE || b < ROMANCE_MIN_AGE) return false;
        return (a >= ADULT && b >= ADULT) || Math.abs(a - b) <= TEEN_GAP;
    }
    function partnersOf(snap) {
        return snap.partners.filter(function (p) { return p.note.indexOf('one night') !== 0; });
    }
    function ageGroup(age) {
        var stages = window.LIFE_STAGES || {};
        var stage = Object.keys(stages).map(function (k) { return stages[k]; }).filter(function (s) {
            return age !== null && age >= s.min && (s.max === null || age <= s.max);
        })[0];
        return stage ? stage.group : 'Unknown';
    }

    /**
     * @param {Object} page { currentYear(), openLife(id, year), openSidebar(), closeSidebar() }
     */
    function create(page) {
        var history = null, data = {}, graph = null;
        var byId = {}, open = {};
        var year = 1, placeId = null, focusId = null, shown = PAGE;
        var filters = { search: '', gender: '', status: '', min: '', max: '' };
        var cache = { key: '', people: [] };

        function name(place) { return place.displayName || place.name || place.id; }
        function children(parentId) {
            return Object.keys(byId).map(function (id) { return byId[id]; }).filter(function (p) {
                var parent = p.parentId || p.parentPlaceId || null;
                return parentId ? parent === parentId : !parent || !byId[parent];
            }).sort(function (a, b) { return name(a).localeCompare(name(b)); });
        }

        // How many living people each place (with everything inside it) held.
        function headcounts() {
            var counts = {};
            (data.characters || []).forEach(function (c) {
                var status = history.personAt(c.id, year).status;
                if (status !== 'alive' && status !== 'unknown') return;
                var at = history.whereAt(c.id, year);
                var id = at && at.id;
                for (var hops = 0; id && byId[id] && hops < 50; hops++) {
                    counts[id] = (counts[id] || 0) + 1;
                    id = byId[id].parentId || byId[id].parentPlaceId;
                }
            });
            return counts;
        }

        function renderTree() {
            var tree = $('placeTree');
            var counts = headcounts();
            var term = $('placeSearch').value.trim().toLowerCase();
            tree.textContent = '';

            function node(place) {
                var kids = children(place.id).map(node).filter(Boolean);
                var matches = !term || name(place).toLowerCase().indexOf(term) !== -1;
                if (term && !matches && !kids.length) return null;
                var expanded = term ? true : !!open[place.id];
                var box = el('div', { 'class': 'location-tree-node' });
                var item = el('div', { 'class': 'location-tree-item' + (place.id === placeId ? ' is-selected' : ''),
                    'data-place': place.id, role: 'button', tabindex: '0', 'aria-pressed': String(place.id === placeId) });
                var toggle = el('button', { type: 'button', 'class': 'location-tree-toggle' + (kids.length ? '' : ' is-leaf'),
                    'data-toggle': place.id, 'aria-label': expanded ? 'Collapse' : 'Expand' },
                    kids.length ? (expanded ? '▾' : '▸') : '•');
                add(item, toggle, el('span', { 'class': 'location-tree-name' }, name(place)),
                    el('span', { 'class': 'location-tree-badge badge-population' }, String(counts[place.id] || 0)));
                box.appendChild(item);
                if (kids.length) {
                    var inner = el('div', { 'class': 'location-tree-children' + (expanded ? ' is-expanded' : '') });
                    kids.forEach(function (kid) { inner.appendChild(kid); });
                    box.appendChild(inner);
                }
                return box;
            }

            children(null).forEach(function (root) { add(tree, node(root)); });
            if (!tree.childElementCount) tree.appendChild(el('p', { 'class': 'tl-none' }, term ? 'No places match.' : 'No places yet.'));
        }

        function residents() {
            var key = placeId + '|' + year;
            if (cache.key !== key) cache = { key: key, people: history.residents(placeId, year) };
            return cache.people;
        }

        function matching(all) {
            var term = filters.search.trim().toLowerCase();
            return all.filter(function (snap) {
                var p = snap.person;
                if (term && p.name.toLowerCase().indexOf(term) === -1) return false;
                if (filters.gender && p.gender !== filters.gender) return false;
                if (filters.min !== '' && !(p.age !== null && p.age >= Number(filters.min))) return false;
                if (filters.max !== '' && !(p.age !== null && p.age <= Number(filters.max))) return false;
                var taken = partnersOf(snap).length > 0;
                if (filters.status === 'single' && (taken || p.age === null || p.age < ROMANCE_MIN_AGE)) return false;
                if (filters.status === 'partnered' && !taken) return false;
                return true;
            });
        }

        function line(label, value) {
            if (!value) return null;
            return add(el('div', { 'class': 'tl-fact' }), el('span', { 'class': 'tl-fact-label' }, label),
                el('span', { 'class': 'tl-fact-value' }, value));
        }
        // Names of people who also live here are the useful ones, so they link.
        function names(label, list, here) {
            if (!list.length) return null;
            var out = el('span', { 'class': 'tl-fact-value tl-people' });
            list.forEach(function (p) {
                var button = el('button', { type: 'button', 'class': 'tl-person' + (here[p.id] ? '' : ' is-away'),
                    'data-person': p.id, 'data-year': String(year), title: here[p.id] ? 'Lives here too' : 'Lives elsewhere' },
                    p.name + (p.status === 'deceased' ? ' †' : ''));
                out.appendChild(button);
            });
            return add(el('div', { 'class': 'tl-fact' }), el('span', { 'class': 'tl-fact-label' }, label), out);
        }

        // What the person in focus and this one already are to each other.
        function connection(focus, snap) {
            var a = focus.person, b = snap.person;
            var notes = [];
            var kin = graph && window.KinGraph.kin(graph, b.id, a.id);
            if (kin) notes.push(kin.term.charAt(0).toUpperCase() + kin.term.slice(1));
            [['partners', 'Partner'], ['friends', 'Friend'], ['rivals', 'Rival'], ['ties', 'Training or work tie']]
                .forEach(function (row) {
                    if (focus[row[0]].some(function (p) { return p.id === b.id; })) notes.push(row[1]);
                });
            var shared = focus.friends.filter(function (f) {
                return snap.friends.some(function (g) { return g.id === f.id; });
            });
            if (shared.length) notes.push('Mutual friend: ' + shared.map(function (p) { return p.name; }).join(', '));
            if (a.age !== null && b.age !== null) {
                var gap = Math.abs(a.age - b.age);
                notes.push(gap ? gap + (gap === 1 ? ' year ' : ' years ') + (b.age > a.age ? 'older' : 'younger') : 'Same age');
            }
            if (!kin && a.age !== null && b.age !== null && a.age >= ROMANCE_MIN_AGE && b.age >= ROMANCE_MIN_AGE) {
                var taken = partnersOf(focus).length || partnersOf(snap).length;
                notes.push(!agesAllowRomance(a.age, b.age) ? 'Friends only at these ages'
                    : taken ? 'Ages fit, but not both single' : 'Both single, ages fit');
            }
            return notes;
        }

        function card(snap, here, focus) {
            var p = snap.person;
            var box = el('article', { 'class': 'tl-card tl-resident' + (p.id === focusId ? ' is-focus' : '') });
            var head = el('div', { 'class': 'tl-resident-head' });
            add(head, el('button', { type: 'button', 'class': 'tl-name', 'data-person': p.id, 'data-year': String(year) }, p.name),
                el('span', { 'class': 'tl-resident-age' }, [p.age === null ? 'Age unknown' : p.age + 'y',
                    p.gender === 'unknown' ? '' : p.gender].filter(Boolean).join(' · ')),
                el('button', { type: 'button', 'class': 'tl-chip', 'data-focus': p.id, 'aria-pressed': String(p.id === focusId) },
                    p.id === focusId ? 'Comparing' : 'Compare'));
            box.appendChild(head);
            if (focus && p.id !== focusId) {
                var tags = el('div', { 'class': 'tl-people tl-connection' });
                connection(focus, snap).forEach(function (note) { tags.appendChild(el('span', { 'class': 'tl-tag' }, note)); });
                box.appendChild(tags);
            }
            var taken = partnersOf(snap);
            var inner = snap.location.length && snap.placeId !== placeId ? snap.location[0] : '';
            add(box,
                taken.length ? names(taken[0].note.split(' since')[0].replace(/^./, function (c) { return c.toUpperCase(); }), taken, here)
                    : (p.age !== null && p.age >= ROMANCE_MIN_AGE ? line('Status', 'Single') : null),
                line('Where', [inner, /^Assumed/.test(snap.whereHow || '') ? snap.whereHow.toLowerCase() : ''].filter(Boolean).join(', ')),
                line('Household', snap.household && snap.household.name + (snap.household.head ? ' (head)' : '')),
                names('Parents', snap.parents, here), names('Siblings', snap.siblings, here),
                names('Children', snap.children, here),
                names('Friends', snap.friends, here), names('Rivals', snap.rivals, here),
                line('Does', snap.jobs.concat(snap.offices, snap.skills.map(function (s) { return s.name; })).join(', ')),
                line('School', snap.schools.join(', ')),
                line('Background', [snap.culture, snap.religion].filter(Boolean).join(' · ')),
                line('Traits', (snap.traits || []).join(', ')));
            return box;
        }

        function renderResults() {
            var list = $('residentList');
            var all = residents();
            var here = {};
            all.forEach(function (s) { here[s.person.id] = true; });
            var focus = focusId ? history.snapshot(focusId, year) : null;
            if (focus && focus.person.status !== 'alive' && focus.person.status !== 'unknown') focus = null;
            var found = matching(all);
            // The person being compared stays at the top, whatever the filters say.
            if (focus) found = [focus].concat(found.filter(function (s) { return s.person.id !== focusId; }));

            $('residentCount').textContent = all.length + (all.length === 1 ? ' person' : ' people') + ' living there'
                + (matching(all).length === all.length ? '' : ', ' + matching(all).length + ' shown');
            list.textContent = '';
            var group = null, grid = null;
            found.slice(0, shown).forEach(function (snap, i) {
                var label = focus && i === 0 ? 'Comparing with' : 'Aged ' + ageGroup(snap.person.age);
                if (label !== group) {
                    group = label;
                    grid = el('div', { 'class': 'tl-grid' });
                    add(list, add(el('section', { 'class': 'tl-year' }), el('h2', {}, label), grid));
                }
                grid.appendChild(card(snap, here, focus));
            });
            if (!found.length) list.appendChild(el('p', { 'class': 'tl-empty' },
                all.length ? 'Nobody matches these filters.' : 'Nobody is recorded as living there that year.'));
            $('moreResidents').hidden = found.length <= shown;
        }

        function field(id, key, node, event) {
            node.id = id;
            node.value = filters[key];
            node.addEventListener(event, function () {
                filters[key] = node.value;
                shown = PAGE;
                renderResults();
            });
            return node;
        }
        function options(label, rows) {
            var node = el('select', { 'aria-label': label });
            rows.forEach(function (row) { node.appendChild(el('option', { value: row[0] }, row[1])); });
            return node;
        }

        function renderMain() {
            var view = $('placeView');
            view.textContent = '';
            if (!placeId || !byId[placeId]) {
                var pick = el('button', { type: 'button', 'class': 'tl-btn tl-pick' }, 'Choose a place');
                pick.addEventListener('click', function (event) { event.stopPropagation(); page.openSidebar(); });
                add(view, add(el('div', { 'class': 'tl-empty' }),
                    el('p', {}, 'Pick a settlement (or any place) to see who lived there in a given year.'), pick));
                return;
            }
            add(view, add(el('header', { 'class': 'tl-who' }), el('h2', {}, name(byId[placeId])),
                el('p', { id: 'residentCount', role: 'status' })));
            var bar = el('div', { 'class': 'tl-yearbar' });
            add(bar, el('button', { type: 'button', 'class': 'tl-btn', 'data-step': '-1', 'aria-label': 'Previous year' }, '‹'),
                add(el('label', {}, 'Year '), el('input', { type: 'number', id: 'placeYear', 'class': 'tl-year-input', min: '-10000', max: '9999', step: '1', value: String(year) })),
                el('button', { type: 'button', 'class': 'tl-btn', 'data-step': '1', 'aria-label': 'Next year' }, '›'),
                el('button', { type: 'button', 'class': 'tl-btn', 'data-goto': String(page.currentYear()) }, 'Now'));
            var bounds = function (id, key, label) {
                return add(el('label', {}, label + ' '), field(id, key, el('input', { type: 'number', min: '0' }), 'input'));
            };
            var row = el('div', { 'class': 'tl-fields tl-resident-filters' });
            add(row, field('residentSearch', 'search', el('input', { type: 'search', placeholder: 'Search names', 'aria-label': 'Search names' }), 'input'),
                field('residentGender', 'gender', options('Gender', [['', 'All genders'], ['female', 'female'], ['male', 'male']]), 'change'),
                field('residentStatus', 'status', options('Relationship status', [['', 'Single or not'], ['single', 'Single (13+)'], ['partnered', 'Partnered']]), 'change'),
                bounds('ageMin', 'min', 'Age from'), bounds('ageMax', 'max', 'to'));
            var more = el('button', { type: 'button', 'class': 'tl-btn tl-more', id: 'moreResidents' }, 'Show more');
            more.addEventListener('click', function () { shown += PAGE; renderResults(); });
            add(view, bar, row, el('div', { id: 'residentList' }), more);
            renderResults();
        }

        function choose(id) {
            placeId = id;
            shown = PAGE;
            renderTree();
            renderMain();
            page.closeSidebar();
        }

        $('placeSearch').addEventListener('input', renderTree);
        $('placeTree').addEventListener('click', function (event) {
            var toggle = event.target.closest('[data-toggle]');
            if (toggle && !toggle.classList.contains('is-leaf')) {
                open[toggle.getAttribute('data-toggle')] = !open[toggle.getAttribute('data-toggle')];
                renderTree();
                return;
            }
            var item = event.target.closest('[data-place]');
            if (item) choose(item.getAttribute('data-place'));
        });
        $('placeTree').addEventListener('keydown', function (event) {
            if ((event.key !== 'Enter' && event.key !== ' ') || !event.target.hasAttribute('data-place')) return;
            event.preventDefault();
            choose(event.target.getAttribute('data-place'));
        });
        $('placeView').addEventListener('click', function (event) {
            var button = event.target.closest('[data-focus]');
            if (!button) return;
            var id = button.getAttribute('data-focus');
            focusId = focusId === id ? null : id;
            renderResults();
            if (focusId) document.querySelector('.tab-content-wrapper').scrollTop = 0;
        });

        return {
            setYear: function (nextYear) {
                if (!Number.isInteger(nextYear) || (typeof window.isValidYear === 'function' && !window.isValidYear(nextYear))) return;
                year = nextYear;
                cache = { key: '', people: [] };
                renderTree();
                renderMain();
            },
            load: function (timeline, worldData) {
                history = timeline;
                data = worldData;
                graph = window.KinGraph ? window.KinGraph.build(data) : null;
                byId = {};
                (data.places || []).forEach(function (p) {
                    if (p && p.id && p.status !== 'deprecated') byId[p.id] = p;
                });
                children(null).forEach(function (p) { if (open[p.id] === undefined) open[p.id] = true; });
                cache = { key: '', people: [] };
            },
            render: function (forYear) {
                year = forYear;
                renderTree();
                renderMain();
            }
        };
    }

    window.TimelinePlaces = { create: create, agesAllowRomance: agesAllowRomance };
})();
