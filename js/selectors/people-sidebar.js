/**
 * people-sidebar.js — the Character Manager's character list, for other pages.
 *
 * LOCATION: js/selectors/people-sidebar.js
 *
 * Same search, filters, age groups and rows. Reads saved data only.
 * Styled by css/people-sidebar.css.
 */
(function () {
    'use strict';

    var COLLAPSE_KEY = 'characterSidebarFiltersCollapsed';

    function make(tag, attrs, text) {
        var node = document.createElement(tag);
        Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function select(label, options) {
        var node = make('select', { 'aria-label': label });
        fill(node, options);
        return node;
    }

    function fill(node, options) {
        var was = node.value;
        node.textContent = '';
        options.forEach(function (o) { node.appendChild(make('option', { value: o[0] }, o[1])); });
        if (options.some(function (o) { return o[0] === was; })) node.value = was;
    }

    function data() { return (window.masterData && window.masterData.data) || {}; }
    function placeName(p) { return p.displayName || p.name || p.id; }
    function parentOf(p) { return p.parentId || p.parentPlaceId || null; }

    function places(parentId) {
        return (data().places || []).filter(function (p) {
            return p && p.status !== 'deprecated' && parentOf(p) === parentId;
        }).map(function (p) { return [p.id, placeName(p)]; })
            .sort(function (a, b) { return a[1].localeCompare(b[1]); });
    }

    function isInside(placeId, areaId) {
        var byId = {};
        (data().places || []).forEach(function (p) { byId[p.id] = p; });
        for (var hops = 0; placeId && hops < 50; hops++) {
            if (placeId === areaId) return true;
            placeId = byId[placeId] ? parentOf(byId[placeId]) : null;
        }
        return false;
    }

    function locationOf(c) {
        return (typeof window.getCurrentLocationId === 'function' && window.getCurrentLocationId(c))
            || c.currentLocationId || c.birthplaceId || null;
    }

    function roles(c) {
        return (c.professions || []).map(function (p) {
            var id = String(p.professionId || p.roleId || p.id || p.name || '');
            return [id, String(p.name || p.title || p.professionName || id)];
        }).filter(function (r) { return r[0]; });
    }

    function isDead(c) { return c.isDeceased === true || typeof c.deathYear === 'number'; }

    function fullName(c) { return [c.name, c.surname].filter(Boolean).join(' ') || 'Unnamed'; }

    function cultureName(id) {
        var found = (data().cultures || []).filter(function (x) { return x && x.id === id; })[0];
        return (found && found.name) || '';
    }

    function ageOf(c) {
        var end = typeof c.deathYear === 'number' ? c.deathYear : data().currentYear;
        return typeof c.birthYear === 'number' && typeof end === 'number' && end >= c.birthYear
            ? end - c.birthYear : null;
    }

    function committed(id) {
        return (data().relationships || []).some(function (r) {
            return r && r.type === 'committed' && (r.participantA === id || r.participantB === id)
                && ['ended', 'declined', 'proposed', 'pending', 'widowed'].indexOf(r.status) === -1;
        });
    }

    function ageGroup(age) {
        var stages = window.LIFE_STAGES || {};
        var found = Object.keys(stages).map(function (k) { return stages[k]; }).filter(function (s) {
            return age !== null && age >= s.min && (s.max === null || age <= s.max);
        })[0];
        return found ? { label: found.group, order: found.min } : { label: 'Unknown age', order: -1 };
    }

    /**
     * @param {Element} root       container placed under the sidebar header
     * @param {Object}  options    { onSelect(characterId) }
     * @returns {{refresh: function(string=)}}
     */
    function mount(root, options) {
        var selectedId = null;

        var search = make('input', { id: 'characterSearch', type: 'search',
            placeholder: 'Search characters…', 'aria-label': 'Search characters', autocomplete: 'off' });
        var searchBox = make('div', { 'class': 'sidebar-search' });
        searchBox.appendChild(search);

        var toggle = make('button', { type: 'button', 'class': 'character-filters__toggle', 'aria-expanded': 'true' });
        toggle.appendChild(make('span', {}, 'Filters'));
        toggle.appendChild(make('span', { 'class': 'character-filters__toggle-icon', 'aria-hidden': 'true' }, '▾'));

        var filters = make('div', { 'class': 'character-filters' });
        var area = [select('Location', []), select('Sub-location', []), select('Further sub-location', [])];
        var gender = select('Gender', [['', 'All genders']]);
        var role = select('Role', [['', 'All roles']]);
        var life = select('Life status', [['', 'Any life status'], ['living', 'Living'], ['deceased', 'Deceased']]);
        var partner = select('Relationship status', [['', 'Committed or single'], ['committed', 'Committed'], ['single', 'Single']]);
        var deadLabel = make('label');
        var dead = make('input', { type: 'checkbox' });
        deadLabel.appendChild(dead);
        deadLabel.appendChild(document.createTextNode(' Include deceased'));
        area.concat([gender, role, life, partner, deadLabel]).forEach(function (n) { filters.appendChild(n); });

        var list = make('div', { id: 'characterList', 'class': 'sidebar-list', 'aria-label': 'Character list' });
        [searchBox, toggle, filters, list].forEach(function (n) { root.appendChild(n); });

        function setCollapsed(yes) {
            filters.hidden = yes;
            toggle.setAttribute('aria-expanded', yes ? 'false' : 'true');
        }
        try { setCollapsed(localStorage.getItem(COLLAPSE_KEY) === 'true'); } catch (e) { setCollapsed(false); }
        toggle.addEventListener('click', function () {
            setCollapsed(!filters.hidden);
            try { localStorage.setItem(COLLAPSE_KEY, String(filters.hidden)); } catch (e) { /* storage blocked */ }
        });

        function fillFilters() {
            var all = data().characters || [];
            var genders = {}, jobs = {};
            all.forEach(function (c) {
                if (c.gender) genders[c.gender] = c.gender;
                roles(c).forEach(function (r) { jobs[r[0]] = r[1]; });
            });
            fill(gender, [['', 'All genders']].concat(Object.keys(genders).sort().map(function (g) { return [g, g]; })));
            fill(role, [['', 'All roles']].concat(Object.keys(jobs).sort().map(function (id) { return [id, jobs[id]]; })));

            var parent = null;
            area.forEach(function (node, i) {
                var choices = i === 0 || parent ? places(parent) : [];
                fill(node, [['', ['All locations', 'All sub-locations', 'All further sub-locations'][i]]].concat(choices));
                node.hidden = i > 0 && !choices.length;
                parent = node.value || null;
            });
        }

        function render() {
            var term = search.value.trim().toLowerCase();
            var chosen = area.map(function (n) { return n.value; }).filter(Boolean).pop();
            var placeById = {};
            (data().places || []).forEach(function (p) { placeById[p.id] = p; });

            var groups = {};
            (data().characters || []).filter(function (c) {
                var name = [c.name, c.surname].filter(Boolean).join(' ') || 'Unnamed';
                if (term && name.toLowerCase().indexOf(term) === -1) return false;
                if (isDead(c) && !dead.checked && life.value !== 'deceased') return false;
                if (life.value === 'living' && isDead(c)) return false;
                if (life.value === 'deceased' && !isDead(c)) return false;
                if (gender.value && c.gender !== gender.value) return false;
                if (role.value && !roles(c).some(function (r) { return r[0] === role.value; })) return false;
                if (partner.value && committed(c.id) !== (partner.value === 'committed')) return false;
                return !chosen || isInside(locationOf(c), chosen);
            }).forEach(function (c) {
                var g = ageGroup(ageOf(c));
                (groups[g.label] = groups[g.label] || { order: g.order, people: [] }).people.push(c);
            });

            list.textContent = '';
            Object.keys(groups).sort(function (a, b) { return groups[b].order - groups[a].order; }).forEach(function (label) {
                var people = groups[label].people;
                var box = make('details', { 'class': 'character-group' });
                box.open = true;
                box.appendChild(make('summary', {}, label + ' (' + people.length + ')'));
                var rows = make('div', { 'class': 'character-list' });
                people.sort(function (a, b) {
                    var x = ageOf(a), y = ageOf(b);
                    if (x !== y) return (y === null ? -1 : y) - (x === null ? -1 : x);
                    return fullName(a).localeCompare(fullName(b));
                }).forEach(function (c) {
                    var row = make('button', { type: 'button', 'data-character-id': c.id,
                        'class': 'character-row' + (isDead(c) ? ' character-row--deceased' : '')
                            + (c.id === selectedId ? ' selected' : ''),
                        'aria-pressed': String(c.id === selectedId) });
                    var icons = window.Icons || {};
                    var name = make('span', { 'class': 'character-row__name' }, fullName(c));
                    if (isDead(c)) {
                        var mark = make('span', { 'class': 'character-row__death-marker', role: 'img',
                            'aria-label': 'Deceased', title: 'Deceased' });
                        mark.innerHTML = icons.CROSS || '+';
                        name.appendChild(mark);
                    }
                    var culture = cultureName(c.cultureId);
                    if (culture) name.appendChild(make('span', { 'class': 'character-row__culture-badge' }, culture));
                    row.appendChild(name);
                    var age = ageOf(c);
                    var place = placeById[locationOf(c)];
                    var details = make('span', { 'class': 'character-row__details' },
                        [age === null ? 'Unknown age' : age === 0 ? '<1y' : age + 'y', place ? placeName(place) : 'No location']
                            .join(' · ') + ' · ');
                    var icon = make('span', { 'class': 'character-row__gender-icon', role: 'img',
                        'aria-label': 'Gender: ' + (c.gender || 'unknown') });
                    icon.innerHTML = c.gender === 'male' ? icons.MALE || '♂'
                        : c.gender === 'female' ? icons.FEMALE || '♀' : icons.GENDER_NEUTRAL || '⚲';
                    details.appendChild(icon);
                    row.appendChild(details);
                    rows.appendChild(row);
                });
                box.appendChild(rows);
                list.appendChild(box);
            });
            if (!list.childElementCount) {
                list.appendChild(make('p', { 'class': 'character-empty-message' }, 'No characters match.'));
            }
        }

        search.addEventListener('input', render);
        filters.addEventListener('change', function () { fillFilters(); render(); });
        list.addEventListener('click', function (event) {
            var row = event.target.closest('[data-character-id]');
            if (row) options.onSelect(row.getAttribute('data-character-id'));
        });

        return {
            refresh: function (id) {
                if (id !== undefined) selectedId = id;
                fillFilters();
                render();
            }
        };
    }

    window.PeopleSidebar = { mount: mount };
})();
