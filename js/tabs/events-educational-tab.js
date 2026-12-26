/**
 * Events Manager — Educational facet.
 * Read-only timeline rendered from EventsQueries.getEducationalEvents.
 */
(function () {
'use strict';

var SCOPE = 'events', TAB_ID = 'educational';
var TYPES = {
    'enrolment': 'Enrolment',
    'graduation': 'Graduation',
    'withdrawal': 'Withdrawal',
    'apprenticeship-start': 'Apprenticeship started',
    'apprenticeship-end': 'Apprenticeship ended'
};

function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
}

function describe(e) {
    if (e.masterId) {
        return esc(e.characterName) + ' with ' + esc(e.masterName) + ' · ' + esc(e.roleName);
    }
    return esc(e.characterName) + ' · ' + esc(e.institutionName);
}

function render(container, context) {
    if (!container) return;
    var Q = window.EventsQueries;
    var result = Q ? Q.getEducationalEvents(context && context.locationId)
        : { available: false, reason: 'EventsQueries is not loaded.' };
    if (!result.available) {
        container.innerHTML = '<p>' + esc(result.reason) + '</p>';
        return;
    }

    var type = container.__eduType || '';
    var events = result.events.filter(function (e) { return !type || e.type === type; });
    var options = '<option value="">All events</option>' + Object.keys(TYPES).map(function (t) {
        return '<option value="' + t + '"' + (t === type ? ' selected' : '') + '>' + TYPES[t] + '</option>';
    }).join('');

    container.innerHTML = '<section class="events-educational">' +
        '<div><label>Show <select data-edu-type>' + options + '</select></label></div>' +
        '<p>' + events.length + ' of ' + result.totalCount + ' event(s)</p>' +
        (events.length
            ? events.map(function (e) {
                return '<article class="events-educational__row"><strong>' + esc(e.year) +
                    ' · ' + TYPES[e.type] + '</strong><div>' + describe(e) + '</div></article>';
            }).join('')
            : '<p>No education or apprenticeship events to show.</p>') +
        '</section>';

    if (container.__eduWired) return;
    container.__eduWired = true;
    container.addEventListener('change', function (e) {
        if (!e.target.matches('[data-edu-type]')) return;
        container.__eduType = e.target.value;
        window.TabManager.renderActive(SCOPE);
    });
}

if (window.TabManager && window.TabManager.register) {
    window.TabManager.register(SCOPE, TAB_ID, render);
}
window.EventsEducationalTab = { id: TAB_ID, render: render };
})();
