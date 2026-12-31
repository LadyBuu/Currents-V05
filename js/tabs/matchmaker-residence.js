/**
 * matchmaker-residence.js — match households without a home to vacant units.
 *
 * LOCATION: js/tabs/matchmaker-residence.js
 */
(function () {
    'use strict';

    var search = '';
    var filtersOpen = true;
    var pickedHousehold = null;
    var pickedUnit = null; // "residenceId:unitNumber"
    var openBuildings = {};
    var host = null;
    var redraw = function () {};

    function esc(v) {
        return String(v === null || v === undefined ? '' : v).replace(/[&<>"]/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
        });
    }
    function place(id) { return id && window.getPlaceById ? window.getPlaceById(id) : null; }
    function placeName(id) {
        var p = place(id);
        return (p && (p.displayName || p.name)) || 'Location unknown';
    }

    /** Households with living members and no residence. */
    function homeless() {
        return window.HouseholdQueries.getAllHouseholds().filter(function (h) {
            return !h.residenceId;
        }).map(function (h) {
            return { h: h, size: window.HouseholdQueries.getHouseholdStatus(h.id).livingCount };
        }).filter(function (e) { return e.size > 0; });
    }

    function vacancies() {
        var out = [];
        window.ResidenceSystem.getAllResidences().forEach(function (r) {
            if (r.isDemolished) return;
            var standing = window.ResidenceSystem.getUnits(r.id).filter(function (u) { return !u.isDemolished; });
            standing.forEach(function (u) {
                if (!u.isVacant) return;
                out.push({
                    key: r.id + ':' + u.unitNumber,
                    r: r,
                    unit: u,
                    label: r.name + (standing.length > 1 ? ', unit ' + u.unitNumber : ''),
                    // A shared building's capacity is split between its units.
                    room: Math.max(1, Math.floor((r.capacity || 10) / standing.length))
                });
            });
        });
        return out;
    }

    /** When the unit last emptied, and who left. */
    function vacatedNote(unit) {
        var past = unit.associationHistory || [];
        var last = past[past.length - 1];
        var when = unit.vacantYear !== null && unit.vacantYear !== undefined
            ? unit.vacantYear
            : last && last.endYear;
        if (!last) return 'Never occupied';
        if (when === null || when === undefined) return 'Vacated, year unknown';
        return 'Vacated ' + when + (last.householdName ? ' by ' + last.householdName : '');
    }

    function fit(entry, vacancy) {
        var score = 0;
        var reasons = [];
        var ratio = entry.size / vacancy.room;
        score += ratio <= 0.5 ? 30 : ratio <= 0.8 ? 25 : ratio <= 1 ? 15 : -20;
        reasons.push((ratio > 1 ? 'Too small' : 'Fits') + ' (' + entry.size + ' of ' + vacancy.room + ')');
        var here = place(entry.h.locationId);
        var there = place(vacancy.r.locationId);
        if (here && there) {
            if (here.id === there.id) { score += 30; reasons.push('Same location'); }
            else if (here.parentId && here.parentId === there.parentId) { score += 15; reasons.push('Same region'); }
            else reasons.push('Different location');
        }
        var condition = vacancy.r.condition;
        score += condition === 'pristine' ? 10 : condition === 'good' ? 5 : condition === 'ruined' ? -20 : 0;
        if (condition) reasons.push(condition.charAt(0).toUpperCase() + condition.slice(1) + ' condition');
        return { score: score, reasons: reasons, tone: score >= 50 ? ['ok', 'Good match'] : score >= 20 ? ['warn', 'Fair match'] : ['danger', 'Poor match'] };
    }

    function suggestions(households, units) {
        var used = {};
        var all = [];
        households.forEach(function (e) {
            units.forEach(function (v) { all.push({ e: e, v: v, fit: fit(e, v) }); });
        });
        return all.sort(function (a, b) { return b.fit.score - a.fit.score; }).filter(function (m) {
            if (used['h' + m.e.h.id] || used['u' + m.v.key]) return false;
            used['h' + m.e.h.id] = used['u' + m.v.key] = true;
            return true;
        }).slice(0, 5);
    }

    function row(kind, id, on, title, detail) {
        return '<button type="button" class="rm-row" data-rs="' + kind + '" data-id="' + esc(id) +
            '" aria-pressed="' + on + '"><strong>' + esc(title) + '</strong><small>' + esc(detail) + '</small></button>';
    }

    // Units of one building share a heading; the best home for the chosen household comes first.
    function unitsHtml(units, household) {
        var order = [];
        var byBuilding = {};
        units.forEach(function (v) {
            if (!byBuilding[v.r.id]) { byBuilding[v.r.id] = []; order.push(v.r.id); }
            byBuilding[v.r.id].push(v);
        });
        function bestFit(list) {
            if (!household) return null;
            return list.map(function (v) { return fit(household, v); })
                .sort(function (a, b) { return b.score - a.score; })[0];
        }
        if (household) {
            order.sort(function (a, b) {
                return bestFit(byBuilding[b]).score - bestFit(byBuilding[a]).score;
            });
        }
        return order.map(function (id) {
            var list = byBuilding[id];
            var best = bestFit(list);
            var rows = list.map(function (v) {
                var result = household ? fit(household, v) : null;
                var verdict = result ? result.tone[1] + ' · ' : '';
                return row('unit', v.key, pickedUnit === v.key, v.label,
                    verdict + 'Room for ' + v.room + ' · ' + placeName(v.r.locationId) + ' · ' + vacatedNote(v.unit));
            }).join('');
            if (list.length === 1) return rows;
            var open = openBuildings[id] === true || list.some(function (v) { return v.key === pickedUnit; });
            var summary = best ? best.tone[1] + ' · ' : '';
            return '<button type="button" class="rm-row rm-building" data-rs="building" data-id="' + esc(id) +
                '" aria-expanded="' + open + '"><strong>' + (open ? '▼ ' : '▶ ') + esc(list[0].r.name) + '</strong><small>' +
                esc(summary + list.length + ' vacant units · ' + placeName(list[0].r.locationId)) + '</small></button>' +
                (open ? '<div class="rm-units">' + rows + '</div>' : '');
        }).join('');
    }

    function listHtml() {
        var q = search.toLowerCase();
        var households = homeless();
        var units = vacancies();
        var shownHouseholds = households.filter(function (e) {
            return (e.h.name + ' ' + placeName(e.h.locationId)).toLowerCase().indexOf(q) !== -1;
        });
        var shownUnits = units.filter(function (v) {
            return (v.label + ' ' + placeName(v.r.locationId)).toLowerCase().indexOf(q) !== -1;
        });
        var best = suggestions(shownHouseholds, shownUnits).map(function (m) {
            return '<div class="rm-card"><div><strong>' + esc(m.e.h.name) + '</strong> → <strong>' + esc(m.v.label) +
                '</strong></div><small class="rm-tone-' + m.fit.tone[0] + '">' + m.fit.tone[1] + '</small><small>' +
                esc(m.fit.reasons.join(' · ')) + '</small><button type="button" class="rm-accept" data-rs="assign" data-household="' +
                esc(m.e.h.id) + '" data-unit="' + esc(m.v.key) + '">Assign</button></div>';
        }).join('');
        return '<section class="rm-place"><div class="rm-columns">' +
            '<div class="rm-column"><h4>Without a home (' + shownHouseholds.length + ')</h4>' +
            (shownHouseholds.map(function (e) {
                return row('household', e.h.id, pickedHousehold === e.h.id, e.h.name,
                    e.size + (e.size === 1 ? ' member · ' : ' members · ') + placeName(e.h.locationId));
            }).join('') || '<p class="rm-empty">Everyone is housed</p>') + '</div>' +
            '<div class="rm-column"><h4>Vacant (' + shownUnits.length + ')</h4>' +
            (unitsHtml(shownUnits, households.filter(function (e) { return e.h.id === pickedHousehold; })[0]) || '<p class="rm-empty">Nothing vacant. Add residences in Household Manager.</p>') +
            '</div></div></section>' +
            (best ? '<h3 class="rm-heading">Suggested matches</h3>' + best : '');
    }

    function barHtml() {
        if (!pickedHousehold && !pickedUnit) return '';
        return '<div class="rm-bar"><span>' + (pickedHousehold && pickedUnit ? 'Household and home chosen'
            : pickedHousehold ? 'Now choose a home' : 'Now choose a household') + '</span>' +
            '<button type="button" class="rm-primary" data-rs="assign-picked"' +
            (pickedHousehold && pickedUnit ? '' : ' disabled') + '>Assign</button>' +
            '<button type="button" data-rs="clear">Clear Selection</button></div>';
    }

    function html() {
        return '<div class="rm"><section class="rm-filters">' +
            '<button type="button" class="rm-filters-head" data-rs="filters" aria-expanded="' + filtersOpen +
            '"><span>FILTERS</span><span>' + (filtersOpen ? '▲' : '▼') + '</span></button>' +
            (filtersOpen ? '<div class="rm-filters-body"><input type="search" data-rs-search placeholder="Search households, homes or places..." aria-label="Search" value="' +
            esc(search) + '"></div>' : '') + '</section><div class="rm-places">' + listHtml() + '</div>' + barHtml() + '</div>';
    }

    function openAssign(householdId, key) {
        var entry = homeless().filter(function (e) { return e.h.id === householdId; })[0];
        var vacancy = vacancies().filter(function (v) { return v.key === key; })[0];
        if (!entry || !vacancy) return;
        var result = fit(entry, vacancy);
        var now = window.getCurrentYear();
        window.openModal({
            title: 'Assign Residence',
            contentHtml: '<div class="rm-modal"><p><strong>' + esc(entry.h.name) + '</strong> → <strong>' +
                esc(vacancy.label) + '</strong></p><div class="rm-card"><small class="rm-tone-' + result.tone[0] + '">' +
                result.tone[1] + '</small><small>' + esc(result.reasons.join(' · ')) + '</small></div>' +
                '<label>Year moved in<input type="number" id="rsYear" value="' + now + '" max="' + now + '"></label></div>',
            confirmText: 'Assign',
            onConfirm: function (modal) {
                var when = Number(modal.querySelector('#rsYear').value);
                if (!Number.isInteger(when) || when > now) {
                    window.showToast('Choose this year or earlier', 'error');
                    return false;
                }
                var done = window.ResidenceSystem.assignHouseholdToUnit(
                    vacancy.r.id, vacancy.unit.unitNumber, entry.h.id, entry.h.name, when);
                if (!done.success) {
                    window.showToast(done.message || done.reason || 'Could not assign the residence', 'error');
                    return false;
                }
                pickedHousehold = pickedUnit = null;
                window.showToast(entry.h.name + ' moved into ' + vacancy.label, 'success');
                redraw();
            }
        });
    }

    function attach(root, redrawFn) {
        host = root;
        redraw = redrawFn;
        root.addEventListener('click', function (e) {
            var el = e.target.closest('[data-rs]');
            if (!el) return;
            var action = el.getAttribute('data-rs');
            var id = el.getAttribute('data-id');
            if (action === 'filters') { filtersOpen = !filtersOpen; redraw(); return; }
            if (action === 'assign') { openAssign(el.getAttribute('data-household'), el.getAttribute('data-unit')); return; }
            if (action === 'assign-picked') { openAssign(pickedHousehold, pickedUnit); return; }
            if (action === 'building') openBuildings[id] = el.getAttribute('aria-expanded') !== 'true';
            if (action === 'household') pickedHousehold = pickedHousehold === id ? null : id;
            if (action === 'unit') pickedUnit = pickedUnit === id ? null : id;
            if (action === 'clear') pickedHousehold = pickedUnit = null;
            redraw();
        });
        root.addEventListener('input', function (e) {
            if (!e.target.matches || !e.target.matches('[data-rs-search]')) return;
            search = e.target.value;
            host.querySelector('.rm-places').innerHTML = listHtml();
        });
    }

    window.MatchmakerResidence = { html: html, attach: attach };
})();
