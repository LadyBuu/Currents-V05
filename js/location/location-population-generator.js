/**
 * Location population generator.
 *
 * Uses the canonical character generator and atomic bulk creation command.
 * A selected location with descendants distributes people to terminal
 * descendant locations; a terminal selection receives the entire batch.
 */
(function () {
    'use strict';

    function esc(value) {
        return typeof window.escapeHtml === 'function'
            ? window.escapeHtml(value)
            : String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
                return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
            });
    }

    function getTerminalLocations(selectedId) {
        var root = window.LocationQueries.getPlace(selectedId);
        if (!root) return [];
        var children = window.LocationQueries.getPlaceChildren(selectedId, false) || [];
        if (!children.length) return [root];

        var result = [];
        var visited = Object.create(null);
        function visit(place) {
            if (!place || !place.id || visited[place.id]) return;
            visited[place.id] = true;
            var descendants = window.LocationQueries.getPlaceChildren(place.id, false) || [];
            if (!descendants.length) {
                result.push(place);
                return;
            }
            descendants.forEach(visit);
        }
        children.forEach(visit);
        return result;
    }

    function randomInt(min, max) {
        return typeof window.randomInt === 'function'
            ? window.randomInt(min, max)
            : Math.floor(Math.random() * (max - min + 1)) + min;
    }

    function openPopulateLocationModal(locationId) {
        var place = window.LocationQueries.getPlace(locationId);
        if (!place) {
            window.showToast && window.showToast('Select a valid location first.', 'error');
            return;
        }
        var destinations = getTerminalLocations(locationId);
        if (!destinations.length) {
            window.showToast && window.showToast('No terminal child locations were found.', 'warning');
            return;
        }

        var destinationSummary = destinations.map(function (item) {
            return '<li><span>' + esc(item.displayName || item.name || 'Unnamed location') +
                '</span><small>' + esc(window.LocationQueries.getLocationTypeName(item.typeId) || 'Location') +
                '</small></li>';
        }).join('');

        var html = '<form class="location-populate-form">' +
            '<p class="location-populate-intro">Generate a random number of characters and place them in the lowest-level locations beneath <strong>' +
            esc(place.displayName || place.name || 'this location') + '</strong>.</p>' +
            '<div class="location-populate-fields">' +
            '<label>Minimum characters<input name="minimum" type="number" min="1" max="500" value="10" required></label>' +
            '<label>Maximum characters<input name="maximum" type="number" min="1" max="500" value="25" required></label>' +
            '</div>' +
            '<div class="location-populate-destinations"><strong>' + destinations.length +
            (destinations.length === 1 ? ' destination' : ' destinations') + '</strong>' +
            '<ul>' + destinationSummary + '</ul></div>' +
            '<p class="location-populate-note">The total will be random within the range. Characters will be distributed as evenly as possible. Their birthplace and current location will be set to their assigned destination.</p>' +
            '</form>';

        window.openModal({
            titleHtml: 'Populate Location',
            contentHtml: html,
            confirmText: 'Generate characters',
            cancelText: 'Cancel',
            onConfirm: function (root) {
                var form = root.querySelector('.location-populate-form');
                if (!form) return false;
                var minimum = parseInt(form.minimum.value, 10);
                var maximum = parseInt(form.maximum.value, 10);
                if (!Number.isInteger(minimum) || !Number.isInteger(maximum) ||
                    minimum < 1 || maximum > 500 || maximum < minimum) {
                    window.showToast && window.showToast('Enter a valid range between 1 and 500.', 'error');
                    return false;
                }
                if (!window.generateRandomCharacterData ||
                    !window.CharacterCreationCommands ||
                    typeof window.CharacterCreationCommands.bulkCreateCharacters !== 'function') {
                    window.showToast && window.showToast('Random character generation is not fully loaded.', 'error');
                    return false;
                }

                // Location Manager loads the culture domain without its UI bootstrap.
                // Rehydrate its read indexes after the world store has finished loading.
                if (window.CultureState &&
                    typeof window.CultureState.hydrateFromMasterData === 'function') {
                    try {
                        window.CultureState.hydrateFromMasterData();
                    } catch (cultureError) {
                        window.showToast && window.showToast('Culture data could not be prepared: ' +
                            (cultureError && cultureError.message ? cultureError.message : String(cultureError)), 'error');
                        return false;
                    }
                }

                var total = randomInt(minimum, maximum);
                var shuffled = destinations.slice();
                for (var i = shuffled.length - 1; i > 0; i--) {
                    var j = randomInt(0, i);
                    var temp = shuffled[i]; shuffled[i] = shuffled[j]; shuffled[j] = temp;
                }

                var generated = [];
                for (var n = 0; n < total; n++) {
                    var destination = shuffled[n % shuffled.length];
                    var character = window.generateRandomCharacterData({ countryId: destination.id });
                    if (!character || character.success !== true) {
                        window.showToast && window.showToast('Generation stopped before anything was saved: ' +
                            (character && character.reason ? character.reason : 'unknown generator error'), 'error');
                        return false;
                    }
                    generated.push(character.data);
                }

                var result = window.CharacterCreationCommands.bulkCreateCharacters(generated);
                if (!result || result.success !== true) {
                    window.showToast && window.showToast('Population was not saved: ' +
                        (result && result.reason ? result.reason : 'unknown error'), 'error');
                    return false;
                }

                if (window.LocationManagerBootstrap &&
                    typeof window.LocationManagerBootstrap.refresh === 'function') {
                    window.LocationManagerBootstrap.refresh();
                }
                if (window.SettlementManagerBootstrap &&
                    typeof window.SettlementManagerBootstrap.refresh === 'function') {
                    window.SettlementManagerBootstrap.refresh();
                }
                var counts = Object.create(null);
                generated.forEach(function (data) {
                    counts[data.currentLocationId] = (counts[data.currentLocationId] || 0) + 1;
                });
                var breakdown = destinations.filter(function (destination) {
                    return counts[destination.id];
                }).map(function (destination) {
                    return (destination.displayName || destination.name || 'Location') + ': ' + counts[destination.id];
                }).join('; ');
                window.showToast && window.showToast(
                    'Created ' + result.count + ' characters. ' + breakdown,
                    'success'
                );
                return true;
            }
        });
    }

    window.LocationPopulationGenerator = {
        getTerminalLocations: getTerminalLocations,
        openPopulateLocationModal: openPopulateLocationModal
    };
})();
