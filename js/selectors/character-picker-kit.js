/**
 * character-picker-kit.js
 *
 * Markers and filters shared by every character picker.
 *   badges(id, anchorId)  gender icon, deceased cross, house, kinship
 *   mountFilters(host, options) -> { matches(id), reset() }
 *
 * The "anchor" is the character the pick is being made for. House and kinship
 * markers are relative to it. Needs no other module at load time.
 */
(function () {
    'use strict';

    var VS = '\uFE0E'; // force text (not emoji) presentation
    var GENDERS = {
        male: { icon: '\u2642' + VS, label: 'Male' },
        female: { icon: '\u2640' + VS, label: 'Female' }
    };

    function _esc(v) {
        return String(v === null || v === undefined ? '' : v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function _character(id) {
        return id && typeof window.getCharacterById === 'function'
            ? window.getCharacterById(id) : null;
    }

    function _locationId(id) {
        var c = _character(id);
        if (!c || typeof window.getCurrentLocationId !== 'function') return null;
        return window.getCurrentLocationId(c) || null;
    }

    function _places() {
        return typeof window.getPlaces === 'function' ? window.getPlaces() || [] : [];
    }

    function _within(characterId, placeId) {
        var id = _locationId(characterId);
        var places = _places();
        for (var guard = 0; id && guard < 100; guard++) {
            if (id === placeId) return true;
            var current = id;
            var place = places.filter(function (p) { return p.id === current; })[0];
            id = place && place.parentId;
        }
        return false;
    }

    function _kin(anchorId, id) {
        var FQ = window.FamilyQueries;
        if (!anchorId || anchorId === id || !FQ ||
            typeof FQ.classifyKinship !== 'function') return null;
        var k = FQ.classifyKinship(anchorId, id);
        return k && k.type !== 'unrelated' && k.type !== 'self' ? k : null;
    }

    function kinLabel(anchorId, id) {
        var k = _kin(anchorId, id);
        if (!k) return '';
        var female = (_character(id) || {}).gender === 'female';
        var male = (_character(id) || {}).gender === 'male';
        function pick(f, m, n) { return female ? f : male ? m : n; }
        var greats = new Array(Math.max(0, (k.generations || 0) - 2) + 1).join('great-');
        switch (k.type) {
            case 'parent': return pick('mother', 'father', 'parent');
            case 'child': return pick('daughter', 'son', 'child');
            case 'sibling': return pick('sister', 'brother', 'sibling');
            case 'grandparent': return pick('grandmother', 'grandfather', 'grandparent');
            case 'grandchild': return pick('granddaughter', 'grandson', 'grandchild');
            case 'great_grandparent': return greats + pick('grandmother', 'grandfather', 'grandparent');
            case 'great_grandchild': return greats + pick('granddaughter', 'grandson', 'grandchild');
            case 'aunt_uncle': return pick('aunt', 'uncle', 'aunt/uncle');
            case 'niece_nephew': return pick('niece', 'nephew', 'niece/nephew');
            case 'cousin':
                if (!k.degree) return 'kin';
                return (k.degree === 1 ? '1st' : k.degree === 2 ? '2nd' : k.degree === 3 ? '3rd' : k.degree + 'th') +
                    ' cousin' + (k.removed ? ' ' + k.removed + '\u00D7 removed' : '');
            default: return 'kin';
        }
    }

    function _mark(cls, text, label) {
        return '<span class="pick-mark ' + cls + '" title="' + _esc(label) +
            '" aria-label="' + _esc(label) + '">' + text + '</span>';
    }

    function badges(id, anchorId) {
        var c = _character(id);
        if (!c) return '';
        var g = GENDERS[c.gender] || { icon: '\u26B2' + VS, label: 'Unknown gender' };
        var html = _mark('pick-gender', g.icon, g.label);
        if (c.isDeceased === true) html += _mark('pick-dead', '\u271D' + VS, 'Deceased');
        var home = anchorId && anchorId !== id ? _locationId(anchorId) : null;
        if (home && _locationId(id) === home) {
            html += _mark('pick-home', '\u2302' + VS, 'Lives in the same place');
        }
        var kin = anchorId ? kinLabel(anchorId, id) : '';
        if (kin) html += _mark('pick-kin', '\u26AD' + VS + ' ' + _esc(kin), 'Blood relative: ' + kin);
        return html;
    }

    // null = the romance domain is not on this page, so nobody can be classed.
    function _partnered(id) {
        var RoQ = window.RomanceQueries;
        if (!RoQ || typeof RoQ.getActiveCommittedPartners !== 'function') return null;
        return (RoQ.getActiveCommittedPartners(id) || []).length > 0;
    }

    function _select(name, label, options) {
        return '<select class="pick-filter" data-pick="' + name + '" aria-label="' + label + '">' +
            options.map(function (o) {
                return '<option value="' + _esc(o[0]) + '">' + _esc(o[1]) + '</option>';
            }).join('') + '</select>';
    }

    function _check(name, label, checked) {
        return '<label class="pick-check"><input type="checkbox" data-pick="' + name + '"' +
            (checked ? ' checked' : '') + '> ' + label + '</label>';
    }

    /**
     * options: anchorId, onChange, show { gender, status, deceased, home, kin,
     * location }, includeDeceased (initial), hideKin (initial).
     * A filter that is not shown never removes anyone.
     */
    function mountFilters(host, options) {
        options = options || {};
        var show = options.show || {};
        var anchorId = options.anchorId || null;
        var state = {
            gender: '', status: '', deceased: options.includeDeceased !== false,
            home: false, hideKin: options.hideKin === true, place: ''
        };
        var html = '<div class="pick-filters">';
        if (show.location !== false) html += '<span class="pick-places"></span>';
        if (show.gender) html += _select('gender', 'Gender', [['', 'Any gender'], ['female', 'Female'], ['male', 'Male']]);
        if (show.status) html += _select('status', 'Relationship status', [['', 'Single or partnered'], ['single', 'Single'], ['partnered', 'Partnered']]);
        if (show.deceased) html += _check('deceased', 'Include deceased', state.deceased);
        if (anchorId && show.home !== false) html += _check('home', '\u2302 Same place', false);
        if (anchorId && show.kin !== false) html += _check('hideKin', 'Hide blood relatives', state.hideKin);
        html += '</div>';
        host.innerHTML = html;

        var places = host.querySelector('.pick-places');

        // One select per level of the location tree; picking a place reveals
        // the next level down.
        function addLevel(parentId) {
            var children = _places().filter(function (p) {
                return (p.parentId || '') === parentId;
            }).sort(function (a, b) {
                return String(a.displayName || a.name).localeCompare(String(b.displayName || b.name));
            });
            if (!places || !children.length) return;
            var holder = document.createElement('span');
            holder.innerHTML = _select('place', 'Location', [['', parentId ? 'Anywhere within' : 'All locations']]
                .concat(children.map(function (p) { return [p.id, p.displayName || p.name || p.id]; })));
            places.appendChild(holder.firstChild);
        }
        addLevel('');

        host.addEventListener('change', function (event) {
            var el = event.target;
            var name = el.getAttribute('data-pick');
            if (!name) return;
            if (name === 'place') {
                while (el.nextSibling) places.removeChild(el.nextSibling);
                if (el.value) addLevel(el.value);
                var chosen = Array.prototype.map.call(places.children, function (s) { return s.value; })
                    .filter(Boolean);
                state.place = chosen.length ? chosen[chosen.length - 1] : '';
            } else {
                state[name] = el.type === 'checkbox' ? el.checked : el.value;
            }
            if (typeof options.onChange === 'function') options.onChange();
        });

        return {
            matches: function (id) {
                var c = _character(id);
                if (!c) return false;
                if (show.deceased && !state.deceased && c.isDeceased === true) return false;
                if (state.gender && c.gender !== state.gender) return false;
                if (state.status === 'single' && _partnered(id) !== false) return false;
                if (state.status === 'partnered' && _partnered(id) !== true) return false;
                if (state.home && _locationId(id) !== _locationId(anchorId)) return false;
                if (state.hideKin && _kin(anchorId, id)) return false;
                if (state.place && !_within(id, state.place)) return false;
                return true;
            },
            reset: function () {
                mountFilters.call(null, host, options);
            }
        };
    }

    function anchor(explicit) {
        if (explicit) return explicit;
        var ui = window.CharacterUIState;
        return ui && typeof ui.getSelectedCharacterId === 'function'
            ? ui.getSelectedCharacterId() || null : null;
    }

    window.CharacterPickerKit = {
        badges: badges,
        kinLabel: kinLabel,
        mountFilters: mountFilters,
        anchor: anchor
    };
})();
