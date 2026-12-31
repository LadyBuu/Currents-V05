/**
 * matchmaker-heartbreak.js — current couples, their children, and the
 * breakup / divorce form.
 *
 * LOCATION: js/tabs/matchmaker-heartbreak.js
 */
(function () {
    'use strict';

    var filters = { search: '', min: '', max: '' };
    var closed = {};
    var filtersOpen = true;
    var host = null;
    var redraw = function () {};

    function esc(v) {
        return String(v === null || v === undefined ? '' : v).replace(/[&<>"]/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
        });
    }
    function year() { return window.getCurrentYear(); }
    function years(n) { return n + (n === 1 ? ' year' : ' years'); }
    function fullName(c) { return [c.name, c.surname].filter(Boolean).join(' '); }
    function badges(c) {
        return window.CharacterPickerKit ? window.CharacterPickerKit.badges(c.id, null) : '';
    }
    function person(id) { return window.CharacterQueries.getCharacter(id); }
    function age(c) {
        var born = Number(c.birthYear);
        if (c.birthYear === null || c.birthYear === undefined || !Number.isFinite(born)) return null;
        var end = c.isDeceased && c.deathYear !== null && c.deathYear !== undefined ? Number(c.deathYear) : year();
        return end - born;
    }
    function born(c) {
        var n = Number(c.birthYear);
        return c.birthYear === null || c.birthYear === undefined || c.birthYear === '' || !Number.isFinite(n) ? null : n;
    }
    function placeName(c) {
        var id = window.getCurrentLocationId && window.getCurrentLocationId(c);
        var p = id && window.getPlaceById && window.getPlaceById(id);
        return (p && (p.displayName || p.name)) || 'Location unknown';
    }
    function typeName(rel) {
        var has = function (a) { return (rel.attributes || []).indexOf(a) !== -1; };
        if (rel.type === 'casual_dating') return 'Courting';
        return has('married') ? 'Marriage' : has('engaged') ? 'Betrothal'
            : has('cohabiting') ? 'Cohabiting' : 'Committed';
    }

    function couples() {
        var seen = {};
        var out = [];
        window.CharacterQueries.getAllCharacters().forEach(function (c) {
            if (!c || c.isDeceased || c.isDeleted) return;
            (window.RelationshipQueries.getForCharacter(c.id) || []).forEach(function (rel) {
                if (seen[rel.id] || rel.status !== 'ongoing') return;
                if (rel.type !== 'committed' && rel.type !== 'casual_dating') return;
                seen[rel.id] = true;
                var a = person(rel.participantA);
                var b = person(rel.participantB);
                if (a && b && !a.isDeceased && !b.isDeceased) out.push({ rel: rel, a: a, b: b });
            });
        });
        return out.sort(function (x, y) { return (x.rel.startYear || Infinity) - (y.rel.startYear || Infinity); });
    }

    /** Children of both, youngest first. */
    function children(couple) {
        if (!window.FamilyQueries) return [];
        var theirs = window.FamilyQueries.getChildIds(couple.b.id);
        return window.FamilyQueries.getChildIds(couple.a.id)
            .filter(function (id) { return theirs.indexOf(id) !== -1; })
            .map(person).filter(Boolean)
            .sort(function (x, y) { return Number(y.birthYear || 0) - Number(x.birthYear || 0); });
    }

    function matches(couple) {
        var search = filters.search.toLowerCase();
        if (search && (fullName(couple.a) + ' ' + fullName(couple.b)).toLowerCase().indexOf(search) === -1) return false;
        var ages = [age(couple.a), age(couple.b)];
        if (filters.min !== '' && !ages.some(function (n) { return n >= Number(filters.min); })) return false;
        if (filters.max !== '' && !ages.some(function (n) { return n !== null && n <= Number(filters.max); })) return false;
        return true;
    }

    // A short list starts open; a long one starts as headings only.
    var shownCount = 0;
    function isOpen(id) { return closed[id] === undefined ? shownCount <= 6 : !closed[id]; }

    function cardHtml(couple) {
        var id = couple.rel.id;
        var open = isOpen(id);
        var since = couple.rel.startYear;
        var kids = children(couple);
        var lastBorn = kids.length && born(kids[0]) !== null ? ' · last child born ' + born(kids[0]) : '';
        function who(c) {
            var n = age(c);
            return esc(fullName(c)) + ' ' + badges(c) + (n === null ? '' : ' (' + n + 'y)');
        }
        var body = kids.length
            ? '<h4>Children (' + kids.length + ')</h4>' + kids.map(function (k, i) {
                var n = age(k);
                return '<p>' + esc(fullName(k)) + ' ' + badges(k) +
                    (i === 0 ? ' <small class="rm-badge-youngest">Youngest</small>' : '') +
                    '<small> · ' + (n === null ? 'age unknown' : years(n)) +
                    (born(k) === null ? '' : ' · born ' + born(k)) + '</small></p>';
            }).join('')
            : '<p class="rm-empty">No children from this union</p>';
        return '<section class="rm-place mm-location">' +
            '<button type="button" class="rm-place-head" data-hb="toggle" data-id="' + esc(id) +
            '" aria-expanded="' + open + '"><span class="rm-place-title"><strong>' + who(couple.a) +
            ' <span class="rm-rank">♡</span> ' + who(couple.b) + '</strong><small>' + esc(typeName(couple.rel)) +
            (since ? ' · ' + years(year() - since) + ' (since ' + since + ')' : '') + ' · ' + esc(placeName(couple.a)) +
            (placeName(couple.a) === placeName(couple.b) ? '' : ' / ' + esc(placeName(couple.b))) + lastBorn +
            '</small></span><span class="rm-place-chevron">' + (open ? '▼' : '▶') + '</span></button>' +
            (open ? '<div class="rm-place-content">' + body +
                '<button type="button" class="rm-danger" data-hb="end" data-id="' + esc(id) + '">✗ ' +
                (typeName(couple.rel) === 'Marriage' ? 'Divorce' : 'Break up') + '</button></div>' : '') +
            '</section>';
    }

    function listHtml() {
        var list = couples().filter(matches);
        shownCount = list.length;
        return list.length ? list.map(cardHtml).join('')
            : '<p class="rm-empty">No current relationships. Create them in the Romance tab.</p>';
    }

    function input(key, type, label) {
        return '<input type="' + type + '" data-hb-filter="' + key + '" placeholder="' + label +
            '" aria-label="' + label + '" value="' + esc(filters[key]) + '">';
    }

    function html() {
        return '<div class="rm"><section class="rm-filters">' +
            '<button type="button" class="rm-filters-head" data-hb="filters" aria-expanded="' + filtersOpen +
            '"><span>FILTERS</span><span>' + (filtersOpen ? '▲' : '▼') + '</span></button>' +
            (filtersOpen ? '<div class="rm-filters-body">' + input('search', 'search', 'Search by name...') +
                '<div class="rm-ages">' + input('min', 'number', 'Min Age') + input('max', 'number', 'Max Age') +
                '</div></div>' : '') +
            '</section><div class="rm-places">' + listHtml() + '</div></div>';
    }

    function openEnd(relationshipId) {
        var couple = couples().filter(function (c) { return c.rel.id === relationshipId; })[0];
        if (!couple) return;
        var kids = children(couple);
        var divorce = typeName(couple.rel) === 'Marriage';
        window.openModal({
            title: divorce ? 'Divorce' : 'Break up',
            contentHtml: '<div class="rm-modal"><p><strong>' + esc(fullName(couple.a)) + '</strong> and <strong>' +
                esc(fullName(couple.b)) + '</strong></p>' +
                (kids.length ? '<div class="rm-card"><small class="rm-tone-warn">They have ' + kids.length +
                    (kids.length === 1 ? ' child' : ' children') + '; the youngest is ' + esc(kids[0].name) +
                    ' (born ' + esc(kids[0].birthYear) + '). The children stay theirs.</small></div>' : '') +
                '<label>Year<input type="number" id="hbYear" value="' + year() + '" max="' + year() + '"' +
                (couple.rel.startYear ? ' min="' + couple.rel.startYear + '"' : '') + '></label>' +
                '<label>Reason<input type="text" id="hbReason" placeholder="e.g. grew apart"></label></div>',
            confirmText: divorce ? 'Divorce' : 'Break up',
            onConfirm: function (modal) {
                var when = Number(modal.querySelector('#hbYear').value);
                if (!Number.isInteger(when) || when > year() || (couple.rel.startYear && when < couple.rel.startYear)) {
                    window.showToast('Choose a year between the start of the relationship and now', 'error');
                    return false;
                }
                var result = window.RomanceCommands.breakUp(relationshipId, {
                    endYear: when,
                    reason: modal.querySelector('#hbReason').value.trim() || (divorce ? 'divorce' : 'breakup')
                });
                if (!result.success) {
                    window.showToast(result.message || result.reason || 'Could not end the relationship', 'error');
                    return false;
                }
                window.showToast(divorce ? 'Divorce recorded' : 'Breakup recorded', 'success');
                redraw();
            }
        });
    }

    function attach(root, redrawFn) {
        host = root;
        redraw = redrawFn;
        root.addEventListener('click', function (e) {
            var el = e.target.closest('[data-hb]');
            if (!el) return;
            var id = el.getAttribute('data-id');
            if (el.getAttribute('data-hb') === 'filters') { filtersOpen = !filtersOpen; redraw(); return; }
            if (el.getAttribute('data-hb') === 'end') { openEnd(id); return; }
            closed[id] = isOpen(id);
            redraw();
        });
        root.addEventListener('input', function (e) {
            var key = e.target.getAttribute && e.target.getAttribute('data-hb-filter');
            if (!key) return;
            filters[key] = e.target.value;
            host.querySelector('.rm-places').innerHTML = listHtml();
        });
    }

    window.MatchmakerHeartbreak = { html: html, attach: attach };
})();
