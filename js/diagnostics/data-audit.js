(function () {
    'use strict';

    var root = document.getElementById('auditGroups');
    var status = document.getElementById('auditStatus');
    function activeAtSelectedYear(record, year, currentYear) {
        if (!record || !Number.isInteger(year)) return false;
        var hasStart = record.startYear !== null && record.startYear !== undefined && record.startYear !== '';
        var hasEnd = record.endYear !== null && record.endYear !== undefined && record.endYear !== '';
        var start = hasStart ? Number(record.startYear) : null;
        var end = hasEnd ? Number(record.endYear) : null;
        if (hasStart && (!Number.isInteger(start) || start > year)) return false;
        if (hasEnd && (!Number.isInteger(end) || end < year)) return false;
        // Historical views must not project undated legacy links backwards.
        if (year !== currentYear && !hasStart) return false;
        if (!hasEnd && record.isActive === false) return false;
        return true;
    }

    var checks = [
        {
            id: 'no-parents',
            title: 'Characters with no parents',
            manager: 'CharacterManager.html',
            tab: 'family',
            detail: 'Family tab',
            test: function (c, d) {
                var edges = Array.isArray(d.parentChildEdges) ? d.parentChildEdges : [];
                var year = Number(d.currentYear);
                var currentYear = Number(d.currentYear);
                return !edges.some(function (edge) {
                    return edge && edge.childId === c.id && edge.parentId &&
                        activeAtSelectedYear(edge, year, currentYear);
                });
            }
        },
        {
            id: 'no-location',
            title: 'Characters with no location',
            manager: 'CharacterManager.html',
            tab: 'location',
            detail: 'Location tab',
            // The dead need no address.
            test: function (c, d) { return !c.isDeceased && !currentPlace(c, d); }
        },
        {
            id: 'no-birth-year',
            title: 'Characters with no birth year',
            manager: 'CharacterManager.html',
            tab: 'identity',
            detail: 'Identity tab',
            test: function (c) { return c.birthYear === null || c.birthYear === undefined || c.birthYear === ''; }
        },
        {
            id: 'no-gender',
            title: 'Characters with no gender',
            manager: 'CharacterManager.html',
            tab: 'identity',
            detail: 'Identity tab',
            test: function (c) {
                return c.gender === null || c.gender === undefined ||
                    String(c.gender).trim() === '' || String(c.gender).toLowerCase() === 'unknown';
            }
        },
        {
            id: 'no-government-leader',
            title: 'Government locations with no active leader',
            manager: 'GovernmentManager.html',
            tab: 'details',
            detail: 'Government details',
            test: function (place, data) {
                if (!place.governmentTypeId) return false;
                var year = Number(data.currentYear);
                var currentYear = Number(data.currentYear);
                var assignments = Array.isArray(place.leaderAssignments) ? place.leaderAssignments : [];
                return !assignments.some(function (assignment) {
                    return activeAtSelectedYear(assignment, year, currentYear);
                });
            }
        }
    ];

    function esc(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
        });
    }

    function charName(character) {
        return [character.name, character.surname].filter(Boolean).join(' ').trim() ||
            character.fullName || character.id || 'Unnamed character';
    }

    function placeName(place) {
        return place.displayName || place.name || place.title || place.id || 'Unnamed location';
    }

    // Where someone lives now: their latest move, otherwise their birthplace.
    function currentPlace(character, data) {
        // Prefer the explicit live location when no move history is available.
        // Birthplace is only a fallback, not a substitute for a known current address.
        var id = character.currentLocationId || character.birthplaceId;
        var latest = -Infinity;
        (Array.isArray(character.moves) ? character.moves : []).forEach(function (move) {
            var year = move && Number(move.year);
            if (move && move.locationId && move.year != null && !isNaN(year) && year > latest) {
                latest = year;
                id = move.locationId;
            }
        });
        return (Array.isArray(data.places) ? data.places : []).filter(function (place) {
            return place && place.id === id;
        })[0] || null;
    }

    function openButton(href) {
        return '<button class="audit-open" type="button" data-audit-href="' + esc(href) + '">Open</button>';
    }

    function issueRow(title, meta, href) {
        return '<div class="audit-issue"><div><div class="audit-issue-name">' + esc(title) + '</div>' +
            (meta ? '<div class="audit-issue-meta">' + esc(meta) + '</div>' : '') + '</div>' +
            (href ? openButton(href) : '') + '</div>';
    }

    function group(key, title, count, body, open) {
        return '<details class="audit-group" data-audit-check="' + esc(key) + '"' + (open ? ' open' : '') + '>' +
            '<summary class="audit-group-heading"><span>' + esc(title) + '</span><span class="audit-group-count">' +
            count + '</span></summary><div class="audit-issues">' + body + '</div></details>';
    }

    function recordHref(manager, parameter, id, tab) {
        return manager + '?' + parameter + '=' + encodeURIComponent(id) + '&tab=' + encodeURIComponent(tab);
    }

    function completenessIssue(check, record, label, parameter, data) {
        var meta = '';
        if (parameter === 'characterId') {
            var born = Number(record.birthYear);
            var place = currentPlace(record, data);
            meta = [record.birthYear == null || record.birthYear === '' || isNaN(born) ? null
                : 'born ' + born, record.isDeceased ? 'deceased' : null, place && placeName(place)]
                .filter(Boolean).join(' · ');
        }
        return issueRow(label, meta, recordHref(check.manager, parameter, record.id, check.tab));
    }

    function renderIntegrity(report, data, wasOpen) {
        var issues = report && Array.isArray(report.issues) ? report.issues.slice() : [];
        var summary = report && report.summary || {};
        var html = '<div class="audit-summary' + (issues.length ? ' audit-summary--bad' : '') + '">' +
            'World integrity: ' + (issues.length ? issues.length + (issues.length === 1 ? ' problem' : ' problems') + ' found'
                : 'no broken links found') +
            '<small>Critical: ' + Number(summary.critical || 0) + ' · Errors: ' + Number(summary.errors || 0) +
            ' · Warnings: ' + Number(summary.warnings || 0) +
            ' · Checks that could not run: ' + Number(summary.validatorsFailed || 0) + '</small></div>';

        var characters = {};
        (data.characters || []).forEach(function (c) { if (c && c.id) characters[c.id] = c; });
        var places = {};
        (data.places || []).forEach(function (p) { if (p && p.id) places[p.id] = p; });

        var groups = {};
        issues.forEach(function (issue) {
            var domain = issue.domain || 'other';
            (groups[domain] || (groups[domain] = [])).push(issue);
        });

        Object.keys(groups).sort().forEach(function (domain) {
            var rows = groups[domain].map(function (issue) {
                var character = issue.recordType === 'character' && characters[issue.recordId];
                var place = issue.recordType === 'place' && places[issue.recordId];
                var label = character ? charName(character) : place ? placeName(place)
                    : issue.recordLabel || issue.recordId;
                var href = character ? recordHref('CharacterManager.html', 'characterId', character.id, 'identity')
                    : '';
                var meta = [label, issue.severity, issue.field,
                    issue.targetId ? 'points to ' + issue.targetId : null].filter(Boolean).join(' · ');
                return issueRow(issue.message, meta, href);
            }).join('');
            var key = 'integrity-' + domain;
            html += group(key, domain.charAt(0).toUpperCase() + domain.slice(1), groups[domain].length, rows,
                wasOpen[key] !== false);
        });
        return html;
    }

    function run() {
        var data = window.masterData && window.masterData.data;
        if (!data) {
            root.innerHTML = '<div class="audit-group"><h2>Audit unavailable</h2>' +
                '<div class="audit-empty">Master data has not loaded.</div></div>';
            status.textContent = 'Data audit could not read master data.';
            return;
        }

        var integrityReport = null;
        var integrityError = null;
        if (window.DataIntegrity && typeof window.DataIntegrity.audit === 'function') {
            try {
                integrityReport = window.DataIntegrity.audit();
            } catch (error) {
                integrityError = error;
            }
        } else {
            integrityError = new Error('The integrity validator did not load.');
        }

        // Keep the groups the user opened or closed across re-runs.
        var wasOpen = {};
        Array.prototype.forEach.call(root.querySelectorAll('details[data-audit-check]'), function (item) {
            wasOpen[item.getAttribute('data-audit-check')] = item.open;
        });

        var characters = Array.isArray(data.characters) ? data.characters : [];
        var places = Array.isArray(data.places) ? data.places : [];
        var totalCompleteness = 0;
        var completenessHtml = checks.map(function (check) {
            var isGovernment = check.id === 'no-government-leader';
            var records = (isGovernment ? places : characters).filter(function (record) {
                try { return check.test(record, data); }
                catch (error) {
                    console.error('[diagnostics] Completeness check failed:', check.id, error);
                    return false;
                }
            });
            totalCompleteness += records.length;
            var body = records.length
                ? records.map(function (record) {
                    return completenessIssue(check, record,
                        isGovernment ? placeName(record) : charName(record),
                        isGovernment ? 'locationId' : 'characterId', data);
                }).join('')
                : '<div class="audit-empty">Nothing missing.</div>';
            return group(check.id, check.title, records.length, body, wasOpen[check.id] === true);
        }).join('');

        var integrityHtml = integrityReport
            ? renderIntegrity(integrityReport, data, wasOpen)
            : '<div class="audit-summary audit-summary--bad">Integrity checks failed to run<small>' +
                esc(integrityError && integrityError.message) + '</small></div>';

        root.innerHTML = integrityHtml + completenessHtml;
        var summary = integrityReport && integrityReport.summary || {};
        status.textContent = 'World integrity: ' + Number(summary.total || 0) + ' issue(s). Checked ' + characters.length + ' characters and ' + places.length +
            ' locations. ' + totalCompleteness + ' missing detail(s) listed; gaps are not necessarily errors.';
    }

    root.addEventListener('click', function (event) {
        var button = event.target.closest('[data-audit-href]');
        if (button) window.location.href = button.getAttribute('data-audit-href');
    });
    window.addEventListener('masterDataUpdated', run);

    if (!window.masterData || !window.masterData.data) {
        root.innerHTML = '<div class="audit-group"><h2>Audit unavailable</h2>' +
            '<div class="audit-empty">Master data is not initialized. Reload Diagnostics after storage has loaded.</div></div>';
        status.textContent = 'Data audit could not read master data.';
        return;
    }
    run();
})();
