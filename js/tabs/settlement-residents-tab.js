/**
 * =============================================================================
 * SETTLEMENT RESIDENTS TAB
 * js/tabs/settlement-residents-tab.js
 * =============================================================================
 *
 * Read-only census of living characters whose resolved current location is
 * the selected settlement or one of its descendants. Household membership,
 * employment and birthplace are deliberately not used as residency proxies.
 * =============================================================================
 */
(function () {
    'use strict';

    var TAB_ID = 'residents';
    var SCOPE = 'settlement';

    function H() { return window.SettlementTabHelpers; }
    function esc(value) { return H().esc(value); }
    function icon(name) { return H().icon(name); }
    function fmtNum(value) { return H().fmtNumber(value); }

    function _locationName(locationId) {
        if (!locationId) return 'Unknown location';
        var place = null;
        try {
            if (window.LocationQueries &&
                typeof window.LocationQueries.getPlaceById === 'function') {
                place = window.LocationQueries.getPlaceById(locationId);
            } else if (typeof window.getPlaceById === 'function') {
                place = window.getPlaceById(locationId);
            }
        } catch (e) { place = null; }
        return place ? (place.displayName || place.name || locationId) : locationId;
    }

    function _collectResidents(locationId) {
        var CQ = window.CharacterQueries;
        var LQ = window.LocationQueries;
        if (!CQ || typeof CQ.getAllCharacters !== 'function' ||
            !LQ || typeof LQ.getCurrentLocationId !== 'function') {
            return { available: false, residents: [], locations: [] };
        }

        var locationIds = [locationId];
        if (typeof LQ.getAllSubLocationIds === 'function') {
            try {
                var descendants = LQ.getAllSubLocationIds(locationId);
                if (Array.isArray(descendants)) {
                    for (var i = 0; i < descendants.length; i++) {
                        if (descendants[i] && locationIds.indexOf(descendants[i]) === -1) {
                            locationIds.push(descendants[i]);
                        }
                    }
                }
            } catch (e) { /* Keep the selected settlement itself in scope. */ }
        }

        var inScope = Object.create(null);
        for (var j = 0; j < locationIds.length; j++) inScope[locationIds[j]] = true;

        var all;
        try { all = CQ.getAllCharacters(); }
        catch (e) { all = null; }
        if (!Array.isArray(all)) return { available: false, residents: [], locations: locationIds };

        var residents = [];
        for (var k = 0; k < all.length; k++) {
            var character = all[k];
            if (!character || !character.id || character.isDeleted === true ||
                character.isDeceased === true) continue;

            var currentLocationId = null;
            try { currentLocationId = LQ.getCurrentLocationId(character.id); }
            catch (e) { currentLocationId = null; }
            if (!currentLocationId || !inScope[currentLocationId]) continue;

            var name = ((character.name || '') + ' ' +
                (character.surname || '')).trim() || 'Unnamed character';
            var age = typeof character.age === 'number' ? character.age : null;
            if (age === null && typeof character.birthYear === 'number'
                && typeof window.getCurrentYear === 'function') {
                var currentYear = window.getCurrentYear();
                if (typeof currentYear === 'number') age = Math.max(0, currentYear - character.birthYear);
            }
            residents.push({
                id: character.id,
                name: name,
                age: age,
                gender: character.gender || '',
                locationId: currentLocationId,
                locationName: _locationName(currentLocationId)
            });
        }

        residents.sort(function (a, b) {
            var byName = a.name.localeCompare(b.name);
            return byName || a.locationName.localeCompare(b.locationName);
        });

        return { available: true, residents: residents, locations: locationIds };
    }

    function _renderRows(residents, search, locationFilter) {
        var query = String(search || '').trim().toLowerCase();
        var rows = residents.filter(function (resident) {
            if (locationFilter && resident.locationId !== locationFilter) return false;
            if (!query) return true;
            return (resident.name + ' ' + resident.locationName + ' ' +
                resident.gender).toLowerCase().indexOf(query) !== -1;
        });

        if (!rows.length) {
            return '<div class="st-empty">' +
                (residents.length ? 'No residents match these filters.' :
                    'No living residents are currently recorded in this settlement.') +
                '</div>';
        }

        var html = '<div class="st-rows">';
        for (var i = 0; i < rows.length; i++) {
            var meta = [rows[i].age === null ? 'Age unknown' : rows[i].age + ' years',
                rows[i].locationName, rows[i].gender || 'Gender unknown']
                .filter(Boolean).join(' · ');
            var genderMarker = typeof window.getGenderIcon === 'function'
                ? window.getGenderIcon(rows[i].gender) : '';
            html += '<div class="st-row">' +
                '<div class="st-row__body">' +
                    '<div class="st-row__title">' +
                        (genderMarker ? '<span class="st-resident-gender-marker" aria-label="' + esc(rows[i].gender || 'Gender unknown') + '">' + genderMarker + '</span> ' : '') +
                        esc(rows[i].name) +
                    '</div>' +
                    '<div class="st-row__meta">' + esc(meta) + '</div>' +
                '</div>' +
            '</div>';
        }
        html += '</div>';
        return html;
    }

    function renderSettlementResidents(container, context) {
        if (!container) return;
        if (!context || !context.locationId) {
            container.innerHTML = '<div class="st-empty">Select a settlement first.</div>';
            return;
        }

        var result = _collectResidents(context.locationId);
        if (!result.available) {
            container.innerHTML = '<div class="st-empty">Character and location data are unavailable.</div>';
            return;
        }

        var locationOptions = '<option value="">All locations in settlement</option>';
        var sortedLocations = result.locations.slice().sort(function (a, b) {
            return _locationName(a).localeCompare(_locationName(b));
        });
        for (var i = 0; i < sortedLocations.length; i++) {
            locationOptions += '<option value="' + esc(sortedLocations[i]) + '">' +
                esc(_locationName(sortedLocations[i])) + '</option>';
        }

        container.__stResidentsData = result.residents;
        container.innerHTML = '<div class="st-tab">' +
            '<div class="st-section">' +
                '<div class="st-section__title">' + icon('USERS') +
                    ' Current Residents <span style="flex:1"></span>' +
                    '<span class="st-stat__value">' + fmtNum(result.residents.length) +
                    '</span></div>' +
                '<div class="st-filters">' +
                    '<div class="st-filters__field">' +
                        '<label class="st-filters__label" for="st-residents-search">Search residents</label>' +
                        '<input id="st-residents-search" class="st-filters__input" type="search" ' +
                            'data-residents-search placeholder="Name, location or gender">' +
                    '</div>' +
                    '<div class="st-filters__field">' +
                        '<label class="st-filters__label" for="st-residents-location">Location</label>' +
                        '<select id="st-residents-location" class="st-filters__select" data-residents-location>' +
                            locationOptions + '</select>' +
                    '</div>' +
                '</div>' +
                '<div data-residents-list>' +
                    _renderRows(result.residents, '', '') +
                '</div>' +
            '</div>' +
        '</div>';

        if (!container.__stResidentsWired) {
            container.__stResidentsWired = true;
            container.addEventListener('input', function (event) {
                if (!event.target || !event.target.matches('[data-residents-search]')) return;
                var search = container.querySelector('[data-residents-search]');
                var location = container.querySelector('[data-residents-location]');
                var host = container.querySelector('[data-residents-list]');
                if (host) host.innerHTML = _renderRows(
                    container.__stResidentsData || [],
                    search ? search.value : '', location ? location.value : '');
            });
            container.addEventListener('change', function (event) {
                if (!event.target || !event.target.matches('[data-residents-location]')) return;
                var search = container.querySelector('[data-residents-search]');
                var location = container.querySelector('[data-residents-location]');
                var host = container.querySelector('[data-residents-list]');
                if (host) host.innerHTML = _renderRows(
                    container.__stResidentsData || [],
                    search ? search.value : '', location ? location.value : '');
            });
        }
    }

    if (window.TabManager && typeof window.TabManager.register === 'function') {
        window.TabManager.register(SCOPE, TAB_ID, renderSettlementResidents);
    } else {
        console.error('settlement-residents-tab: TabManager is unavailable; tab was not registered.');
    }

    window.renderSettlementResidents = renderSettlementResidents;
})();
