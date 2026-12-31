/**
 * matchmaker-romance.js — the Romance tab, Surprise Me and Late Spring,
 * laid out like the original (v04) matchmaker.
 *
 * LOCATION: js/tabs/matchmaker-romance.js
 *
 * The age filters include minors; dating is not restricted to adults only.
 */
(function () {
    'use strict';

    var MIN_AGE = 12;
    var AGE_GROUPS = [['gUnder18', 'Under 18', 12, 17], ['g18_24', '18–24', 18, 24], ['g25_34', '25–34', 25, 34], ['g35_44', '35–44', 35, 44], ['g45_54', '45–54', 45, 54], ['g55_64', '55–64', 55, 64], ['g65_74', '65–74', 65, 74], ['g75plus', '75+', 75, Infinity]];

    var filters = {
        search: '', showAll: false, widowed: false, deceased: false, partnered: false,
        min: '', max: '', exact: '', groups: {}
    };
    var filtersOpen = true;
    var closedPlaces = {};
    var selected = new Set();
    var host = null;
    var redraw = function () {};

    function esc(v) {
        return String(v === null || v === undefined ? '' : v).replace(/[&<>"]/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
        });
    }
    function icon(name) { return (window.Icons && window.Icons[name]) || ''; }
    function fullName(c) { return [c.name, c.surname].filter(Boolean).join(' '); }
    function genderSign(c) { return c.gender === 'male' ? '♂' : c.gender === 'female' ? '♀' : '⚥'; }
    function year() { return window.getCurrentYear(); }
    function years(n) { return n + (n === 1 ? ' year' : ' years'); }

    function age(c) {
        if (c.birthYear === null || c.birthYear === undefined || c.birthYear === '') return null;
        var born = Number(c.birthYear);
        var died = c.isDeceased && c.deathYear !== null && c.deathYear !== undefined ? Number(c.deathYear) : null;
        var value = (died === null ? year() : died) - born;
        return Number.isFinite(value) ? value : null;
    }

    function eligibleCharacters() {
        return window.CharacterQueries.getAllCharacters().filter(function (c) {
            var a = c && !c.isDeleted ? age(c) : null;
            return a !== null && a >= MIN_AGE;
        });
    }

    /** Holders of an excluded role are never picked automatically. */
    function autoMatchable(c) {
        return !(window.RoleQueries && window.RoleQueries.isExcludedFromMatchmaking(c.id));
    }

    /** Automatic suggestions: no one under 12, and anyone under 18 only within two years of their age. */
    function agesSuit(a, b) {
        var x = age(a);
        var y = age(b);
        var youngest = (window.RomanceRules && window.RomanceRules.MIN_AGE_CASUAL_DATING) || 12;
        if (Math.min(x, y) < youngest) return false;
        return Math.min(x, y) >= 18 || Math.abs(x - y) <= 2;
    }

    function placeId(c) {
        return (window.getCurrentLocationId && window.getCurrentLocationId(c)) || 'unknown';
    }

    /** Under-20 Surprise Me pairs require the same known, exact current location. */
    function sameKnownLocation(a, b) {
        if (typeof window.getCurrentLocationId !== 'function') return false;
        var locationA = window.getCurrentLocationId(a);
        var locationB = window.getCurrentLocationId(b);
        return !!locationA && !!locationB && locationA === locationB;
    }

    function locationRulePasses(a, b) {
        return (age(a) >= 20 && age(b) >= 20) || sameKnownLocation(a, b);
    }
    function placeName(id) {
        var p = id !== 'unknown' && window.getPlaceById && window.getPlaceById(id);
        return (p && (p.displayName || p.name)) || 'Location unknown';
    }

    function romances(id) {
        var all = window.RelationshipQueries.getForCharacter(id) || [];
        return all.filter(function (r) {
            return r.type === 'committed' || r.type === 'casual_dating' || r.type === 'one_night_stand';
        });
    }
    function partnerOf(rel, id) { return rel.participantA === id ? rel.participantB : rel.participantA; }

    function history(c) {
        var all = romances(c.id);
        var past = all.filter(function (r) { return r.status === 'ended' || r.status === 'widowed'; });
        past.sort(function (a, b) { return (b.endYear || 0) - (a.endYear || 0); });
        var partnered = all.some(function (r) { return r.status === 'ongoing' && r.type !== 'one_night_stand'; });
        var widowed = past.filter(function (r) { return r.status === 'widowed'; });
        return {
            past: past,
            widowedFrom: widowed[0] || null,
            status: partnered ? 'partnered' : widowed.length ? 'widowed' : 'single'
        };
    }

    function rank(c) {
        var r = window.getActiveRankDisplay && window.getActiveRankDisplay(c);
        return r ? (r.display || '') : '';
    }

    function kinship(a, b) {
        if (!window.FamilyQueries || typeof window.FamilyQueries.classifyKinship !== 'function') return '';
        var k = window.FamilyQueries.classifyKinship(a.id, b.id);
        if (!k || k.type === 'unrelated' || k.type === 'self') return '';
        var label = window.FamilyRules && window.FamilyRules.kinshipLabel
            ? window.FamilyRules.kinshipLabel(k.type) : String(k.type).replace(/_/g, ' ');
        return 'Blood relation: ' + label;
    }

    function gapNote(a, b) {
        var gap = Math.abs(age(a) - age(b));
        var tone = gap <= 2 ? ['ok', 'ideal'] : gap <= 5 ? ['dim', 'moderate']
            : gap <= 10 ? ['warn', 'acceptable'] : ['danger', 'large'];
        return '<span class="rm-tone-' + tone[0] + '">Age gap: ' + years(gap) + ' (' + tone[1] + ')</span>';
    }

    // ---------------------------------------------------------------- list

    function matches(c, h) {
        var a = age(c);
        if (filters.search && fullName(c).toLowerCase().indexOf(filters.search.toLowerCase()) === -1) return false;
        if (!filters.showAll) {
            if (h.status === 'partnered' && !filters.partnered) return false;
            if (h.status === 'widowed' && !filters.widowed) return false;
            if (c.isDeceased && !filters.deceased) return false;
        }
        if (filters.min !== '' && a < Number(filters.min)) return false;
        if (filters.max !== '' && a > Number(filters.max)) return false;
        if (filters.exact !== '' && a !== Number(filters.exact)) return false;
        var on = AGE_GROUPS.filter(function (g) { return filters.groups[g[0]]; });
        return !on.length || on.some(function (g) { return a >= g[2] && a <= g[3]; });
    }

    function rowHtml(c, h) {
        var status = h.status.charAt(0).toUpperCase() + h.status.slice(1);
        var mark = h.status === 'partnered' ? '♡ ' : h.status === 'widowed' ? '⌆ ' : '';
        var rankText = rank(c);
        var last = h.past[0] && h.past[0].endYear;
        return '<button type="button" class="rm-row" data-rm="pick" data-id="' + esc(c.id) +
            '" aria-pressed="' + selected.has(c.id) + '">' +
            '<span class="rm-row-name">' + (rankText ? '<small class="rm-rank">' + esc(rankText) + '</small> ' : '') +
            mark + '<strong>' + esc(fullName(c)) + '</strong>' +
            (h.past.length ? ' <span class="rm-badge" title="Past relationships">📜 ' + h.past.length + '</span>' : '') +
            '</span><small>' + age(c) + ' years · born ' + esc(c.birthYear) + ' · ' +
            (window.CharacterPickerKit
                ? window.CharacterPickerKit.badges(c.id, null)
                : genderSign(c)) + ' · ' + status +
            (autoMatchable(c) ? '' : ' · no auto-match') +
            (last ? ' · last ended ' + esc(last) : '') + '</small></button>';
    }

    /** Who could be matched: alive, unattached and not excluded by their role. */
    function available(entry) {
        return !entry.c.isDeceased && entry.h.status !== 'partnered' && autoMatchable(entry.c);
    }

    /** Is there at least one man and woman here that Suggest would consider? */
    function hasPair(entries) {
        var men = [];
        var women = [];
        entries.filter(available).forEach(function (entry) {
            var gender = String(entry.c.gender || '').toLowerCase();
            if (gender === 'male') men.push(entry.c);
            else if (gender === 'female') women.push(entry.c);
        });
        return men.some(function (m) {
            return women.some(function (w) {
                return agesSuit(m, w) && locationRulePasses(m, w) &&
                    Math.abs(age(m) - age(w)) <= 10 && !kinship(m, w);
            });
        });
    }

    // Filled while the list is drawn, for "Suggest here".
    var pools = {};

    function placesHtml() {
        pools = {};
        var peopleByPlace = {};
        eligibleCharacters().forEach(function (c) {
            var h = history(c);
            if (!matches(c, h)) return;
            var id = placeId(c);
            var group = peopleByPlace[id] || (peopleByPlace[id] = { male: [], female: [], other: [] });
            var gender = String(c.gender || '').toLowerCase();
            group[gender === 'male' ? 'male' : gender === 'female' ? 'female' : 'other'].push({ c: c, h: h });
        });

        function column(title, list) {
            list.sort(function (x, y) { return Number(x.c.birthYear) - Number(y.c.birthYear); });
            return '<section class="rm-column"><h4>' + title + ' (' + list.length + ')</h4>' +
                (list.map(function (entry) { return rowHtml(entry.c, entry.h); }).join('') || '<p class="rm-empty">None</p>') +
                '</section>';
        }

        function peopleHtml(id) {
            var group = peopleByPlace[id];
            if (!group) return '';
            return '<div class="rm-columns">' + column('♂ Male', group.male) +
                column('♀ Female', group.female) +
                (group.other.length ? column('⚥ Other', group.other) : '') + '</div>';
        }

        var tree = window.LocationViewModels && typeof LocationViewModels.buildLocationTree === 'function'
            ? LocationViewModels.buildLocationTree({}) : [];
        function everyone(id) {
            var group = peopleByPlace[id];
            return group ? group.male.concat(group.female, group.other) : [];
        }
        /** Everyone living in the place or anywhere inside it. */
        function inside(node) {
            return (node.children || []).reduce(function (all, child) {
                return all.concat(inside(child));
            }, everyone(node.id));
        }
        function tally(entries, gender) {
            return entries.filter(function (e) { return String(e.c.gender || '').toLowerCase() === gender; }).length;
        }
        function verdict(node, parent, pair, below) {
            if (below) {
                return '<div class="rm-verdict"><span>Smaller places inside ' + esc(node.name) +
                    ' have a match. Start there.</span></div>';
            }
            if (pair) {
                return '<div class="rm-verdict rm-verdict--yes"><span>A match is possible in ' + esc(node.name) +
                    '.</span><button type="button" data-rm="suggest-here" data-id="' + esc(node.id) +
                    '">Suggest matches here</button></div>';
            }
            return '<div class="rm-verdict"><span>No match within ' + esc(node.name) + '. ' +
                (parent ? 'Look wider, in ' + esc(parent.name) + '.' : 'There is nowhere wider to look.') +
                '</span></div>';
        }
        function renderNode(node, depth, parent) {
            var all = inside(node);
            if (!all.length) return '';
            var group = peopleByPlace[node.id];
            var children = (node.children || []).map(function (child) { return renderNode(child, depth + 1, node); }).join('');
            var below = (node.children || []).some(function (child) { return pools[child.id] && pools[child.id].pair; });
            var pair = below || hasPair(all);
            pools[node.id] = { name: node.name, pair: pair,
                people: all.filter(available).map(function (e) { return e.c; }) };
            var open = !Object.prototype.hasOwnProperty.call(closedPlaces, node.id) || !closedPlaces[node.id];
            return '<section class="rm-place mm-location mm-location--level-' + Math.min(depth + 1, 5) + '">' +
                '<button type="button" class="rm-place-head" data-rm="place" data-id="' + esc(node.id) +
                '" aria-expanded="' + open + '"><span class="rm-place-title"><strong>' + esc(node.name) +
                '</strong><small>' + esc(node.typeName || 'Location') + '</small></span>' +
                '<span class="rm-place-count">♂ ' + tally(all, 'male') + ' · ♀ ' + tally(all, 'female') +
                (pair && !below ? ' <span class="rm-pair-chip">♡ match here</span>' : '') + '</span>' +
                '<span class="rm-place-chevron">' + (open ? '▼' : '▶') + '</span></button>' +
                (open ? '<div class="rm-place-content">' + verdict(node, parent, pair, below) +
                    (children ? '<div class="rm-location-children">' + children + '</div>' : '') +
                    (group ? '<div class="rm-location-own">' +
                        (children ? '<h4>Living in ' + esc(node.name) + ' itself</h4>' : '') +
                        peopleHtml(node.id) + '</div>' : '') + '</div>' : '') + '</section>';
        }

        var html = tree.map(function (node) { return renderNode(node, 0, null); }).join('');
        var unknown = peopleByPlace.unknown;
        if (unknown) {
            var unknownCount = unknown.male.length + unknown.female.length + unknown.other.length;
            var openUnknown = !Object.prototype.hasOwnProperty.call(closedPlaces, 'unknown') || !closedPlaces.unknown;
            html += '<section class="rm-place mm-location mm-location--unknown"><button type="button" class="rm-place-head" data-rm="place" data-id="unknown" aria-expanded="' + openUnknown + '">' +
                '<span class="rm-place-title"><strong>Location unknown</strong><small>Unassigned location</small></span>' +
                '<span class="rm-place-count">' + unknownCount + ' people</span><span class="rm-place-chevron">' +
                (openUnknown ? '▼' : '▶') + '</span></button>' +
                (openUnknown ? '<div class="rm-place-content">' + peopleHtml('unknown') + '</div>' : '') +
                '</section>';
        }
        return html || '<p class="rm-empty">No characters match filters</p>';
    }

    function check(key, label, on) {
        return '<label><input type="checkbox" data-rm-filter="' + key + '"' + (on ? ' checked' : '') + '> ' +
            label + '</label>';
    }
    function number(key, label) {
        return '<input type="number" min="' + MIN_AGE + '" data-rm-filter="' + key + '" placeholder="' + label +
            '" aria-label="' + label + '" value="' + esc(filters[key]) + '">';
    }

    function filtersHtml() {
        return '<section class="rm-filters">' +
            '<button type="button" class="rm-filters-head" data-rm="filters" aria-expanded="' + filtersOpen +
            '"><span>FILTERS</span><span>' + (filtersOpen ? '▲' : '▼') + '</span></button>' +
            (filtersOpen ? '<div class="rm-filters-body">' +
                '<input type="search" data-rm-filter="search" placeholder="Search..." aria-label="Search" value="' +
                esc(filters.search) + '">' +
                '<div class="rm-checks">' + check('showAll', 'Show All', filters.showAll) +
                check('widowed', 'Widowed', filters.widowed) + check('deceased', 'Deceased', filters.deceased) +
                check('partnered', 'Partnered', filters.partnered) + '</div>' +
                '<div class="rm-ages">' + number('min', 'Min Age') + number('max', 'Max Age') +
                number('exact', 'Exact Age') + '<button type="button" data-rm="clear-ages">Clear Ages</button></div>' +
                '<div class="rm-checks">' + AGE_GROUPS.map(function (g) {
                    return check('group:' + g[0], g[1], filters.groups[g[0]]);
                }).join('') + '</div>' +
                '<small>Select exactly 2 characters to create a romantic relationship</small></div>' : '') +
            '</section>';
    }

    function barHtml() {
        if (!selected.size) return '';
        var names = Array.from(selected).map(function (id) {
            var c = window.CharacterQueries.getCharacter(id);
            return c ? c.name : '';
        });
        return '<div class="rm-bar"><span>' + selected.size + ' selected · ' + esc(names.join(', ')) + '</span>' +
            '<button type="button" class="rm-primary" data-rm="create"' + (selected.size === 2 ? '' : ' disabled') +
            '>Create Relationship</button><button type="button" data-rm="clear">Clear Selection</button></div>';
    }

    function html() {
        return '<div class="rm">' + filtersHtml() +
            '<div class="mm-actions"><button type="button" data-rm="surprise">Surprise Me (5 Matches)</button>' +
            '<button type="button" data-rm="late-spring">Late Spring (Widowed)</button>' +
            '<button type="button" data-rm="expand-all">Open all places</button>' +
            '<button type="button" data-rm="collapse-all">Close all places</button></div>' +
            '<div class="rm-places">' + placesHtml() + '</div>' + barHtml() + '</div>';
    }

    // ------------------------------------------------------- surprise matches

    /** Opposite-sex suggestions are preferred; same-sex suggestions remain possible at a lower rate. */
    function surpriseMatches(limit, pool) {
        var singles = (pool || eligibleCharacters()).filter(function (c) {
            return !c.isDeceased && autoMatchable(c) && history(c).status !== 'partnered';
        });
        var used = new Set();
        var found = [];
        function genderKey(c) {
            return String(c.gender || '').trim().toLowerCase();
        }
        for (var attempt = 0; attempt < limit * 120 && found.length < limit; attempt++) {
            var available = singles.filter(function (c) { return !used.has(c.id); });
            if (available.length < 2) break;
            var a = window.pickRandom(available);
            var partners = available.filter(function (c) { return c.id !== a.id; });
            var b = window.pickRandom(partners);
            if (!agesSuit(a, b) || !locationRulePasses(a, b)) continue;
            var gap = Math.abs(age(a) - age(b));
            var ageChance = gap <= 2 ? 1 : gap <= 5 ? 0.3 : gap <= 10 ? 0.1 : 0;
            if (!ageChance) continue;
            var sameSex = genderKey(a) && genderKey(a) === genderKey(b) &&
                (genderKey(a) === 'male' || genderKey(a) === 'female');
            var chance = ageChance * (sameSex ? 0.12 : 1);
            if (Math.random() >= chance) continue;
            used.add(a.id);
            used.add(b.id);
            found.push({ pair: [a, b], sameSex: sameSex });
        }
        return found.sort(function (x, y) {
            return Math.abs(age(x.pair[0]) - age(x.pair[1])) - Math.abs(age(y.pair[0]) - age(y.pair[1]));
        });
    }

    function createRelationship(a, b, context, done) {
        context = context || {};
        context.defaultType = 'committed';
        window.openRelationshipModal(a, b, function () {
            if (done) done();
            redraw();
        }, context);
    }

    function openSurprise(pool, where) {
        var found = surpriseMatches(5, pool);
        if (!found.length) { window.showToast('No compatible matches found', 'error'); return; }
        var cards = found.map(function (pair, i) {
            var a = pair.pair[0];
            var b = pair.pair[1];
            var here = placeId(a) === placeId(b);
            var related = kinship(a, b);
            return '<div class="rm-card" data-index="' + i + '"><div>' +
                [a, b].map(function (c) {
                    return genderSign(c) + ' <strong>' + esc(fullName(c)) + '</strong> (' + age(c) + 'y)';
                }).join(' <span class="rm-rank">♡</span> ') + '</div>' +
                '<small>' + gapNote(a, b) + '<br>' + esc(a.name) + ': ' + esc(placeName(placeId(a))) + ' · ' +
                esc(b.name) + ': ' + esc(placeName(placeId(b))) + '<br>' +
                (here ? 'Same location' : 'Different locations') + '</small>' +
                (pair.sameSex ? '<small class="rm-tone-warn">Same-sex match: less likely to be suggested. This is a lower-probability option, not an exclusion.</small>' : '') +
                (related ? '<small class="rm-tone-danger">' + esc(related) + '</small>' : '') +
                '<button type="button" class="btn primary" data-accept="' + i + '">Accept Match</button></div>';
        }).join('');
        window.openModal({
            title: where ? 'Matches in ' + where : 'Surprise Matches',
            contentHtml: '<div class="rm-modal">' + cards +
                '<small>Accept a match to choose the relationship type, start year and living arrangements.</small></div>',
            cancelText: 'Close',
            onMount: function (modal) {
                modal.addEventListener('click', function (e) {
                    var button = e.target.closest('[data-accept]');
                    if (!button) return;
                    var pair = found[Number(button.getAttribute('data-accept'))];
                    createRelationship(pair.pair[0], pair.pair[1], null, function () {
                        var card = button.closest('.rm-card');
                        if (card) card.remove();
                    });
                });
            }
        });
    }

    // ------------------------------------------------------------ late spring

    function widowedPair() {
        var widowed = eligibleCharacters().filter(function (c) {
            var h = history(c);
            return !c.isDeceased && autoMatchable(c) && h.widowedFrom && h.status !== 'partnered';
        });
        for (var i = 0; i < widowed.length; i++) {
            for (var j = i + 1; j < widowed.length; j++) {
                var a = widowed[i];
                var b = widowed[j];
                var exes = history(a).past.some(function (r) { return partnerOf(r, a.id) === b.id; });
                if (!exes && !kinship(a, b) && agesSuit(a, b)) return [a, b];
            }
        }
        return null;
    }

    function loss(c) {
        var rel = history(c).widowedFrom;
        var spouseId = partnerOf(rel, c.id);
        var spouse = window.CharacterQueries.getCharacter(spouseId);
        var since = rel.endYear ? year() - rel.endYear : null;
        var kids = function (id) { return window.FamilyQueries ? window.FamilyQueries.getChildIds(id) : []; };
        var theirs = kids(spouseId);
        var children = kids(c.id).filter(function (id) { return theirs.indexOf(id) !== -1; }).length;
        return {
            since: since,
            text: 'Previously married to ' + (spouse ? fullName(spouse) : 'unknown') + ' (widowed' +
                (rel.endYear ? ' in ' + rel.endYear + ', ' + years(since) + ' ago' : '') + ', ' +
                children + (children === 1 ? ' child)' : ' children)')
        };
    }

    function openLateSpring() {
        var pair = widowedPair();
        if (!pair) { window.showToast('No compatible widowed pairs found', 'error'); return; }
        var a = pair[0];
        var b = pair[1];
        var losses = [loss(a), loss(b)];
        function person(c, l) {
            return '<p><strong>' + esc(fullName(c)) + '</strong> (' + age(c) + 'y)<br><small>' + esc(l.text) + '</small></p>';
        }
        var recent = [a, b].map(function (c, i) {
            var since = losses[i].since;
            return since !== null && since < 2
                ? '<small class="rm-tone-warn">' + esc(c.name) + ' was widowed only ' + years(since) + ' ago.</small>' : '';
        }).join('');
        var intro = '<div class="rm-card"><small class="rm-rank">Late Spring Romance</small>' +
            '<small>' + esc(a.name) + ': ' + esc(losses[0].text) + '</small>' +
            '<small>' + esc(b.name) + ': ' + esc(losses[1].text) + '</small></div>';

        window.openModal({
            title: 'Late Spring Romance',
            contentHtml: '<div class="rm-modal"><div class="rm-card">' + person(a, losses[0]) +
                '<p class="rm-pair">' + genderSign(a) + ' ' + (a.gender === b.gender ? 'Same-sex pair' : 'Heterosexual pair') +
                ' ' + genderSign(b) + '</p>' + person(b, losses[1]) + gapNote(a, b) + recent + '</div>' +
                '<div class="rm-card"><small>Both have experienced the loss of a spouse and may be seeking ' +
                'companionship, practical partnership, or a new chapter in their lives.</small></div>' +
                '<small>Next you set the relationship type, start year and living arrangements.</small></div>',
            confirmText: 'Create Late Spring Romance',
            onConfirm: function () {
                createRelationship(a, b, {
                    introHtml: intro,
                    notes: 'Late spring romance - both found companionship after loss'
                });
            }
        });
    }

    // ----------------------------------------------------------------- events

    function onClick(e) {
        var el = e.target.closest('[data-rm]');
        if (!el) return;
        var action = el.getAttribute('data-rm');
        var id = el.getAttribute('data-id');
        if (action === 'surprise') { openSurprise(); return; }
        if (action === 'suggest-here' && pools[id]) { openSurprise(pools[id].people, pools[id].name); return; }
        if (action === 'expand-all') closedPlaces = {};
        if (action === 'collapse-all') {
            closedPlaces = { unknown: true };
            Object.keys(pools).forEach(function (key) { closedPlaces[key] = true; });
        }
        if (action === 'late-spring') { openLateSpring(); return; }
        if (action === 'create') {
            var pair = Array.from(selected).map(function (x) { return window.CharacterQueries.getCharacter(x); });
            createRelationship(pair[0], pair[1], null, function () { selected.clear(); });
            return;
        }
        if (action === 'filters') filtersOpen = !filtersOpen;
        if (action === 'place') closedPlaces[id] = !closedPlaces[id];
        if (action === 'clear') selected.clear();
        if (action === 'clear-ages') filters.min = filters.max = filters.exact = '';
        if (action === 'pick') {
            if (selected.has(id)) selected.delete(id);
            else if (selected.size < 2) selected.add(id);
            else { window.showToast('Maximum 2 characters for romantic relationships', 'error'); return; }
        }
        redraw();
    }

    function onInput(e) {
        var key = e.target.getAttribute && e.target.getAttribute('data-rm-filter');
        if (!key) return;
        if (key.indexOf('group:') === 0) filters.groups[key.slice(6)] = e.target.checked;
        else if (e.target.type === 'checkbox') filters[key] = e.target.checked;
        else filters[key] = e.target.value;
        // Only the list changes, so typing keeps its focus.
        host.querySelector('.rm-places').innerHTML = placesHtml();
    }

    function attach(root, redrawFn) {
        host = root;
        redraw = redrawFn;
        root.addEventListener('click', onClick);
        root.addEventListener('input', onInput);
    }

    window.MatchmakerRomance = { html: html, attach: attach };
})();
