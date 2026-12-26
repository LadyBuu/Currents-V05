(function () {
    'use strict';

    var root = document.getElementById('auditGroups');
    var status = document.getElementById('auditStatus');
    var checks = [
        {
            id: 'no-parents',
            title: 'Characters with no parents',
            manager: 'CharacterManager.html',
            tab: 'family',
            detail: 'Family tab',
            test: function (c, d) {
                var edges = Array.isArray(d.parentChildEdges) ? d.parentChildEdges : [];
                return !edges.some(function (edge) {
                    return edge && edge.childId === c.id && edge.parentId &&
                        edge.isActive !== false &&
                        (edge.endYear === null || edge.endYear === undefined);
                });
            }
        },
        {
            id: 'no-location',
            title: 'Characters with no location',
            manager: 'CharacterManager.html',
            tab: 'location',
            detail: 'Location tab',
            test: function (c) { return !c.currentLocationId; }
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
            test: function (place) {
                if (!place.governmentTypeId) return false;
                var assignments = Array.isArray(place.leaderAssignments) ? place.leaderAssignments : [];
                return !assignments.some(function (assignment) {
                    return assignment && (assignment.isActive === true ||
                        (assignment.isActive !== false &&
                        (assignment.endYear === null || assignment.endYear === undefined)));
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

    function completenessIssue(check, record, label, parameter) {
        var href = check.manager + '?' + parameter + '=' + encodeURIComponent(record.id) +
            '&tab=' + encodeURIComponent(check.tab);
        return '<div class="audit-issue"><div><div class="audit-issue-name">' + esc(label) +
            '</div><div class="audit-issue-meta">' + esc(record.id) + ' · ' +
            esc(check.detail) + '</div></div><button class="audit-open" type="button" data-audit-href="' +
            esc(href) + '">Open record</button></div>';
    }

    function renderIntegrity(report) {
        var issues = report && Array.isArray(report.issues) ? report.issues : [];
        var summary = report && report.summary ? report.summary : {};
        var heading = '<section class="audit-group" aria-label="World integrity">' +
            '<div class="audit-group-heading"><span>World integrity</span>' +
            '<span class="audit-group-count">' + Number(summary.total || 0) + ' issue(s)</span></div>' +
            '<div class="audit-issues">';
        heading += '<div class="audit-empty">Critical: ' + Number(summary.critical || 0) +
            ' · Errors: ' + Number(summary.errors || 0) +
            ' · Warnings: ' + Number(summary.warnings || 0) +
            ' · Failed checks: ' + Number(summary.validatorsFailed || 0) + '</div>';

        if (!issues.length) {
            heading += '<div class="audit-empty">No integrity issues found in the checks currently enabled.</div>';
            return heading + '</div></section>';
        }

        var groups = {};
        issues.forEach(function (issue) {
            var domain = issue.domain || 'other';
            if (!groups[domain]) groups[domain] = [];
            groups[domain].push(issue);
        });

        Object.keys(groups).sort().forEach(function (domain) {
            heading += '<div class="audit-issue"><div class="audit-issue-name">' +
                esc(domain.charAt(0).toUpperCase() + domain.slice(1)) +
                ' · ' + groups[domain].length + ' issue(s)</div></div>';
            groups[domain].forEach(function (issue) {
                var meta = [issue.severity, 'owner: ' + (issue.domainOwner || issue.domain || 'core'),
                    issue.recordType, issue.recordId ? '#' + issue.recordId : null,
                    issue.field, issue.targetId ? '→ ' + issue.targetId : null]
                    .filter(Boolean).join(' · ');
                heading += '<div class="audit-issue"><div><div class="audit-issue-name">' +
                    esc(issue.message) + '</div><div class="audit-issue-meta">' +
                    esc(meta) + '</div><div class="audit-issue-meta">Repair: ' +
                    esc(issue.repair || 'not assessed') + '</div></div></div>';
            });
        });
        return heading + '</div></section>';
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
                        isGovernment ? 'locationId' : 'characterId');
                }).join('')
                : '<div class="audit-empty">No issues found.</div>';
            return '<details class="audit-group" data-audit-check="' + check.id + '">' +
                '<summary class="audit-group-heading"><span>' + esc(check.title) +
                '</span><span class="audit-group-count">' + records.length + ' issue' +
                (records.length === 1 ? '' : 's') + '</span></summary>' +
                '<div class="audit-issues">' + body + '</div></details>';
        }).join('');

        var integrityHtml = integrityReport
            ? renderIntegrity(integrityReport)
            : '<section class="audit-group"><div class="audit-group-heading">World integrity</div>' +
                '<div class="audit-empty">Integrity checks failed to load: ' +
                esc(integrityError && integrityError.message) + '</div></section>';

        root.innerHTML = integrityHtml + completenessHtml;
        var summary = integrityReport && integrityReport.summary || {};
        status.textContent = 'World integrity: ' + Number(summary.total || 0) +
            ' issue(s), ' + Number(summary.validatorsFailed || 0) + ' failed validator(s). ' +
            'Completeness checklist: checked ' + characters.length + ' characters and ' +
            places.length + ' locations. ' + totalCompleteness + ' completeness issue(s). ' +
            'Completeness gaps are not automatically data corruption.';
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
