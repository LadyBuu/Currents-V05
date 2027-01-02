// js/tabs/character-skills-tab.js
/**
 * =============================================================================
 * STILL WATERS - CHARACTER SKILLS TAB
 * (js/tabs/character-skills-tab.js)
 * =============================================================================
 *
 * LOCATION: js/tabs/character-skills-tab.js
 *
 * The Skills tab of the Character Manager. Shows the character's
 * professions, dated employment history, education history, subject progress,
 * literacy, traits, and (when the apprenticeship domain is loaded) mastership and
 * apprenticeship relationships.
 *
 * WRITE SURFACE:
 *   This tab is the primary edit surface for:
 *     - Professions      (add, remove, set primary, add specialization)
 *     - Employment      (add, end, remove dated employment records)
 *     - Literacy         (toggle isLiterate)
 *     - Traits           (add, remove — mirrors the Identity tab)
 *
 *   This tab is READ-ONLY for:
 *     - Education        (enrollments are edited via the Education Manager)
 *     - Education history (recorded by the education domain)
 *     - Subject progress (written by the education / learning pipeline)
 *     - Apprenticeship   (edited via the Apprenticeship Manager)
 *
 *   The read-only sections render an explanatory note pointing the user
 *   at the correct manager. No silent no-ops. No write surface that
 *   bypasses a domain that owns the data.
 *
 * RENDERER CONTRACT (from CharacterManagerBootstrap):
 *   fn(container, context)
 *   container  HTMLElement  — already emptied by TabManager
 *   context    { characterId, character }  — CharacterQueries projection
 *
 * DATA SOURCES:
 *   - CharacterViewModels.buildSkillsModel(characterId)
 *     Skills, education and apprenticeship sections use this model.
 *   - CharacterCommands.getEmploymentHistory(characterId)
 *     Employment section reads the character-owned dated employment records.
 *
 *   - CharacterCommands.addProfession / removeProfession /
 *     setPrimaryProfession / addProfessionSpecialization / updateProfession
 *     / setLiterate / addTrait / removeTrait / persist   — writes only
 *
 *   - window.getRoles()      — role picker source, guarded
 *   - window.LocationQueries.getAllPlaces() — work-location picker source, guarded
 *   - window.CharacterManagerBootstrap.renderActive()
 *                            — post-write refresh
 *
 * COLLAPSED-STATE PERSISTENCE:
 *   Global per-tab via CharacterUIState.getCollapsed('skills', key) /
 *   setCollapsed. Not per-character. Matches the four shipped tabs.
 *
 * FILTERS: none. The lists are short enough that a filter bar would be
 * noise. If a future revision needs one, add it inside the Professions
 * section and persist via CharacterUIState.setFilters('skills', id, {}).
 *
 * DEPENDENCIES (required at load):
 *   - TabManager              (self-registration)
 *   - formatting.js           (escapeHtml)
 *   - icons.js                (Icons)
 *   - CharacterUIState        (collapsed state)
 *   - CharacterViewModels     (buildSkillsModel)
 *   - CharacterCommands       (all writers)
 *
 * DEPENDENCIES (optional, guarded at call time):
 *   - window.getRoles()                       add-profession picker
 *   - window.CharacterManagerBootstrap.renderActive()  post-write refresh
 *   - window.showToast                        error surfacing
 *
 * TIME CONTRACT: uses window.getCurrentYear for date display only.
 *
 * ICON POLICY: SVG from icons.js. No emojis. No literal Unicode glyphs
 *              except the section toggle ▶ / ▼ used by every tab.
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Initial revision.
 *     - Seven collapsible sections, all default expanded:
 *         Literacy / Professions / Employment / Education /
 *         Subject Progress / Apprenticeship / Traits.
 *     - Professions: full edit — add (inline modal), remove (confirm),
 *       set primary (one click), add specialization (inline modal).
 *     - Literacy: one-click toggle via setLiterate.
 *     - Traits: chip row + add / remove via small inline modals
 *       (mirrors the Identity tab's trait editing; the Skills tab shows
 *       the same data because "what this character can do" spans both
 *       professions and dispositions).
 *     - Education, Education History, Subject Progress: read-only, with
 *       a note pointing at the Education Manager.
 *     - Apprenticeship: read-only when ApprenticeshipQueries is loaded,
 *       otherwise an "unavailable" message pointing at the
 *       Apprenticeship Manager.
 *     - Every write ends with _persistAndWarn(...) (one persist call
 *       per user action, warning toast on failure, in-memory write
 *       stands) and CharacterManagerBootstrap.renderActive() (explicit
 *       refresh; the state subscription would also fire, but calling
 *       renderActive is deterministic and matches the four shipped
 *       tabs).
 *     - Empty states are three-way where applicable: no-context /
 *       no-items / no-apprenticeship-domain. Every section that can be
 *       empty distinguishes "no data yet" from "feature unavailable".
 * =============================================================================
 */

(function () {
    'use strict';

    // =========================================================================
    // 0. CONSTANTS
    // =========================================================================

    var TAB_ID = 'skills';
    var SCOPE  = 'character';

    var SECTIONS = [
        { key: 'literacy',      label: 'Literacy',           icon: 'BOOK' },
        { key: 'professions',   label: 'Professions',        icon: 'ROLES' },
        { key: 'employment',   label: 'Employment',         icon: 'ROLES' },
        { key: 'education',     label: 'Education',          icon: 'EDUCATION' },
        { key: 'progress',      label: 'Subject Progress',   icon: 'CHART' },
        { key: 'apprenticeship',label: 'Apprenticeship',     icon: 'TEACHER' },
        { key: 'traits',        label: 'Traits',             icon: 'PERSON' }
    ];

    // =========================================================================
    // 1. SMALL HELPERS
    // =========================================================================

    function _esc(v) {
        if (typeof window.escapeHtml === 'function') return window.escapeHtml(v);
        if (v === null || v === undefined) return '';
        return String(v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function _isMissing(v) { return v === undefined || v === null; }
    function _hasId(v) { return typeof v === 'string' && v.length > 0; }

    function _icon(name) {
        if (window.Icons && typeof window.Icons[name] === 'string') {
            return window.Icons[name];
        }
        if (window.Icons && typeof window.Icons.CIRCLE === 'string') {
            return window.Icons.CIRCLE;
        }
        return '';
    }

    function _uiState() { return window.CharacterUIState || null; }

    function _commands() { return window.CharacterCommands || null; }

    function _toast(msg, type) {
        if (typeof window.showToast === 'function') {
            try { window.showToast(msg, type || 'info'); }
            catch (e) { /* non-fatal */ }
        } else if (typeof console !== 'undefined' && console.warn) {
            console.warn('[skills-tab] ' + (type || 'info') + ': ' + msg);
        }
    }

    function _refresh() {
        if (window.CharacterManagerBootstrap
            && typeof window.CharacterManagerBootstrap.renderActive === 'function') {
            try { window.CharacterManagerBootstrap.renderActive(); }
            catch (e) { /* non-fatal */ }
        }
    }

    function _year(v) {
        if (typeof window.formatYear === 'function') return window.formatYear(v);
        if (_isMissing(v)) return '?';
        return String(v);
    }

    function _isCollapsed(key) {
        var ui = _uiState();
        if (!ui || typeof ui.getCollapsed !== 'function') return false;
        return ui.getCollapsed(TAB_ID, key) === true;
    }

    function _setCollapsed(key, collapsed) {
        var ui = _uiState();
        if (!ui || typeof ui.setCollapsed !== 'function') return;
        ui.setCollapsed(TAB_ID, key, collapsed);
    }

    // =========================================================================
    // 2. PERSISTENCE HELPER (one persist call per user action)
    // =========================================================================
    //
    // Education / apprenticeship / roles modals all use this pattern:
    // the command mutates canonical state, then we persist once. A
    // persist failure produces a warning toast; the in-memory write
    // stands (the debounced save will retry).
    //
    // Every write in this tab funnels through this helper. Never call
    // CharacterCommands.persist() from a read path.

    function _persistAndWarn(successMessage) {
        var CC = _commands();
        if (!CC || typeof CC.persist !== 'function') {
            return false;
        }
        var result = null;
        try { result = CC.persist(); }
        catch (e) { result = { success: false, persisted: false, reason: e.message || String(e) }; }
        if (!result || result.success !== true || result.persisted !== true) {
            _toast(
                'Change was accepted in memory, but the durable save failed. ' +
                (result && result.reason ? result.reason : 'Use the save status to retry.'),
                'warning'
            );
            return false;
        }
        if (successMessage) _toast(successMessage, 'success');
        return true;
    }

    // =========================================================================
    // 3. SECTION SHELL
    // =========================================================================

    function _sectionHtml(section, bodyHtml) {
        var collapsed = _isCollapsed(section.key);
        var cls = 'character-tab-section' + (collapsed ? '' : ' is-expanded');
        var ariaExpanded = collapsed ? 'false' : 'true';
        return '' +
            '<div class="' + cls + '" data-section="' + _esc(section.key) + '">' +
                '<button type="button" class="character-tab-section__header" ' +
                    'aria-expanded="' + ariaExpanded + '" ' +
                    'data-action="toggle-section" ' +
                    'data-section-key="' + _esc(section.key) + '">' +
                    '<span class="character-tab-section__toggle" aria-hidden="true">' +
                        (collapsed ? '\u25B6' : '\u25BC') +
                    '</span>' +
                    '<span class="character-tab-section__icon" aria-hidden="true">' +
                        _icon(section.icon) +
                    '</span>' +
                    '<span class="character-tab-section__title">' +
                        _esc(section.label) +
                    '</span>' +
                '</button>' +
                '<div class="character-tab-section__body">' +
                    bodyHtml +
                '</div>' +
            '</div>';
    }

    function _empty(message) {
        return '<div class="character-tab-empty">' + _esc(message) + '</div>';
    }

    function _unavailable(message) {
        return '<div class="character-tab-unavailable">' + _esc(message) + '</div>';
    }

    function _note(message) {
        return '<div class="character-tab-note">' + _esc(message) + '</div>';
    }

    function _readonlyNote(message) {
        return '<div class="character-tab-note character-skills-note-spaced">' +
            _esc(message) +
        '</div>';
    }

    // =========================================================================
    // 4. LITERACY SECTION
    // =========================================================================

    function _bodyLiteracy(model) {
        if (!model.literacy) {
            if (model.historicalSnapshot) {
                return _unavailable('Literacy history is unavailable for this year; no dated literacy projection exists.');
            }
            var err = model.errors && model.errors.literacy
                ? model.errors.literacy : 'unknown error';
            return _unavailable('Literacy could not be loaded: ' + err);
        }

        var lit = model.literacy;
        var status = lit.isLiterate ? 'Literate' : 'Illiterate';
        var tone = lit.isLiterate ? 'var(--ok)' : 'var(--dim)';

        var toggleLabel = lit.isLiterate
            ? 'Mark as Illiterate'
            : 'Mark as Literate';

        return '' +
            '<div class="character-tab-field">' +
                '<div class="character-tab-field__label">Status</div>' +
                '<div class="character-tab-field__value">' +
                    '<span style="color:' + tone + ';font-weight:600;">' +
                        _esc(status) +
                    '</span>' +
                    ' &middot; ' +
                    _esc(lit.literacyLevel + '% literacy') +
                    ' (' + _esc(lit.tierLabel) + ')' +
                    (lit.canTeach
                        ? ' &middot; <span class="character-skills-teaching">can teach</span>'
                        : '') +
                '</div>' +
            '</div>' +
            '<div class="character-tab-actions">' +
                '<input type="number" class="character-tab-input character-skills-level" ' +
                    'data-field="literacy-level" min="0" max="100" step="1" ' +
                    'aria-label="Literacy level (0 to 100)" ' +
                    'value="' + _esc(lit.literacyLevel) + '">' +
                '<button type="button" class="character-tab-btn" ' +
                    'data-action="set-literacy-level">Set level</button>' +
                '<button type="button" class="character-tab-btn" ' +
                    'data-action="toggle-literacy">' +
                    _esc(toggleLabel) +
                '</button>' +
            '</div>' +
            _note('30% or higher counts as literate; 76% or higher can teach.');
    }

    // =========================================================================
    // 5. PROFESSIONS SECTION
    // =========================================================================

    function _professionRowHtml(p, historicalSnapshot) {
        var primaryBadge = p.historicalPrimaryUnknown
            ? '<span class="character-tab-history__badge">Primary status unknown</span>'
            : (p.primary
                ? '<span class="character-tab-history__badge">Primary</span>'
                : '');

        var specChips = '';
        if (Array.isArray(p.specs) && p.specs.length > 0) {
            for (var i = 0; i < p.specs.length; i++) {
                specChips += '<span class="character-tab-btn-small" ' +
                    'class="character-skills-static">' +
                    _esc(p.specs[i]) +
                '</span>';
            }
        } else {
            specChips = '<span class="character-tab-note">' +
                (p.historicalSpecializationsUnknown ? 'Specialisations unknown' : 'No specializations') +
                '</span>';
        }

        return '' +
            '<div class="character-tab-rank-row" ' +
                'data-profession-id="' + _esc(p.id) + '">' +
                '<div class="character-tab-rank-main">' +
                    '<span class="character-tab-rank-name">' +
                        _esc(p.roleName) +
                    '</span>' +
                    primaryBadge +
                    '<span class="character-skills-accent-small">' +
                        _esc(typeof p.skillLevel === 'number' ? p.skillLevel + '%' : 'Unknown') +
                    '</span>' +
                    '<span class="character-tab-note">' +
                        _esc(p.tierLabel) +
                    '</span>' +
                '</div>' +
                '<div class="character-skills-chip-row character-skills-chip-row--full" ' +
                        'style="margin-top:0.375rem;">' +
                    specChips +
                '</div>' +
                '<div class="character-tab-rank-actions">' +
                    (historicalSnapshot ? '' : (
                        (p.primary
                            ? ''
                            : '<button type="button" class="character-tab-btn-small" ' +
                                  'data-action="set-primary" ' +
                                  'data-profession-id="' + _esc(p.id) + '">' +
                                  'Make primary' +
                              '</button>') +
                        '<button type="button" class="character-tab-btn-small" ' +
                            'data-action="set-profession-level" ' +
                            'data-profession-id="' + _esc(p.id) + '">' +
                            'Set skill' +
                        '</button>' +
                        '<button type="button" class="character-tab-btn-small" ' +
                            'data-action="add-specialization" ' +
                            'data-profession-id="' + _esc(p.id) + '">' +
                            'Add spec' +
                        '</button>' +
                        '<button type="button" class="character-tab-btn-small danger" ' +
                            'data-action="remove-profession" ' +
                            'data-profession-id="' + _esc(p.id) + '">' +
                            'Remove' +
                        '</button>'
                    )) +
                '</div>' +
            '</div>';
    }

    function _bodyProfessions(model) {
        if (!model.professions) {
            var err = model.errors && model.errors.professions
                ? model.errors.professions : 'unknown error';
            return _unavailable('Professions could not be loaded: ' + err);
        }

        var html = '';
        if (model.professions.length === 0) {
            if (model.historicalSnapshot) {
                html += _unavailable('No dated profession records can be confirmed for this year; absence of a retained record does not prove that no profession existed.');
            } else {
                html += _empty(
                    'No professions recorded. Use "Add Profession" to grant one.'
                );
            }
        } else {
            for (var i = 0; i < model.professions.length; i++) {
                html += _professionRowHtml(model.professions[i], model.historicalSnapshot);
            }
        }

        if (model.historicalProfessionsMayBeIncomplete && model.professions.length > 0) {
            html += _readonlyNote('Only retained profession records with dated projections are shown. Removed or legacy records may be unavailable.');
        }

        var canAddProfession = (typeof window.getRoles === 'function')
            && (typeof (window.CharacterCommands || {}).addProfession === 'function');
        var addAttrs = canAddProfession
            ? ''
            : ' disabled title="Role catalogue and addProfession command are required"';

        if (model.historicalSnapshot) {
            html += _readonlyNote('Profession skill levels are shown as recorded for this year. Historical snapshots are read-only.');
        } else {
            html += '<div class="character-tab-actions">' +
                '<button type="button" class="character-tab-btn" ' +
                    'data-action="add-profession"' + addAttrs + '>' +
                    '+ Add Profession' +
                '</button>' +
            '</div>';
        }

        return html;
    }


    // =========================================================================
    // 6. EMPLOYMENT SECTION
    // =========================================================================

    function _employmentTypeLabel(type) {
        var labels = {
            self_employed: 'Self-employed',
            full_time: 'Full-time',
            part_time: 'Part-time',
            casual: 'Casual',
            seasonal: 'Seasonal',
            contract: 'Contract',
            internship: 'Internship',
            apprenticeship: 'Apprenticeship',
            unspecified: 'Unspecified'
        };
        return labels[type] || type || 'Unspecified';
    }

    function _employmentLocationName(locationId) {
        if (!_hasId(locationId)) return '';
        var LQ = window.LocationQueries;
        var place = LQ && typeof LQ.getPlace === 'function'
            ? LQ.getPlace(locationId) : null;
        return place ? (place.displayName || place.name || locationId) : locationId;
    }

    function _annualEmploymentSalary(record) {
        var salary = Number(record.salary);
        if (!Number.isFinite(salary) || salary < 0) return null;
        if (record.paymentFrequency === 'hourly') {
            var hours = Number(record.hoursPerWeek);
            return Number.isFinite(hours) && hours > 0 ? salary * hours * 52 : null;
        }
        if (record.paymentFrequency === 'weekly') return salary * 52;
        if (record.paymentFrequency === 'monthly') return salary * 12;
        return salary;
    }

    function _employmentRowHtml(record) {
        var selfEmployed = record.employmentType === 'self_employed';
        var title = record.roleName || record.roleId || (selfEmployed ? 'Independent work' : 'Employment');
        var employer = selfEmployed
            ? 'Self-employed'
            : (record.employerName || record.employerId || 'Employer not named');
        var status = record.endDate
            ? 'Ended ' + record.endDate
            : 'Active';
        var annualSalary = record.salary === null || record.salary === undefined
            ? null : _annualEmploymentSalary(record);
        var pay = annualSalary === null
            ? 'Income/pay not recorded'
            : String(Math.round((annualSalary + Number.EPSILON) * 100) / 100) + ' G/year';
        var location = record.workLocationId
            ? _employmentLocationName(record.workLocationId) : '';
        return '' +
            '<div class="character-tab-rank-row" data-employment-id="' + _esc(record.id) + '">' +
                '<div class="character-tab-rank-main">' +
                    '<span class="character-tab-rank-name">' + _esc(title) + '</span>' +
                    '<span class="character-tab-note">' + _esc(_employmentTypeLabel(record.employmentType)) +
                        ' &middot; ' + _esc(status) + '</span>' +
                    '<span class="character-tab-note">' + _esc(employer) + '</span>' +
                    (location ? '<span class="character-tab-note">Work location: ' + _esc(location) + '</span>' : '') +
                    '<span class="character-tab-note">' + _esc(pay) + '</span>' +
                    '<span class="character-tab-note">From ' + _esc(record.startDate) + '</span>' +
                '</div>' +
                '<div class="character-tab-rank-actions">' +
                    (!record.endDate && record.canEnd !== false
                        ? '<button type="button" class="character-tab-btn-small" data-action="end-employment" data-employment-id="' + _esc(record.id) + '">End</button>'
                        : '') +
                    '<button type="button" class="character-tab-btn-small danger" data-action="remove-employment" data-employment-id="' + _esc(record.id) + '">Remove</button>' +
                '</div>' +
            '</div>';
    }

    // Posts at settlement facilities are managed in Settlement Manager, so
    // they are listed here without edit controls.
    function _facilityJobsHtml(characterId, year) {
        var definitions = window.SettlementFeatureDefinitions;
        var data = window.masterData && window.masterData.data;
        if (!definitions || !data) return '';
        var jobs = definitions.getFacilityJobs(data, characterId).filter(function (job) {
            return year === null || job.startYear <= year;
        });
        if (!jobs.length) return '';
        return jobs.map(function (job) {
            var ended = typeof job.endYear === 'number' && (year === null || job.endYear < year);
            return '<div class="character-tab-rank-row"><div class="character-tab-rank-main">' +
                '<span class="character-tab-rank-name">' + _esc(job.title) + '</span>' +
                '<span class="character-tab-note">' + _esc(job.facility) + ' &middot; ' +
                    _esc(job.startYear + ' \u2013 ' + (ended ? job.endYear : 'now')) + '</span>' +
                '<span class="character-tab-note">' + _esc(job.annualWage + ' G/year') + ' &middot; ' +
                    _esc(_employmentLocationName(job.locationId)) + '</span>' +
                '<span class="character-tab-note">Managed in Settlements</span>' +
                '</div></div>';
        }).join('');
    }

    function _bodyEmployment(characterId) {
        var CC = _commands();
        if (!CC || typeof CC.getEmploymentHistory !== 'function') {
            return _unavailable('Employment history commands are not loaded.');
        }
        var records = CC.getEmploymentHistory(characterId);
        if (!Array.isArray(records)) records = [];
        var year = null;
        try {
            year = typeof window.getCurrentYear === 'function' ? window.getCurrentYear() : null;
            if (typeof year !== 'number' || !isFinite(year) || Math.floor(year) !== year) year = null;
        } catch (e) { year = null; }
        if (year !== null) {
            records = records.filter(function(record) {
                if (!record) return false;
                var startYear = typeof record.startDate === 'string'
                    ? parseInt(record.startDate.slice(0, 4), 10) : null;
                return typeof startYear !== 'number' || !isFinite(startYear) || startYear <= year;
            }).map(function(record) {
                var projected = Object.assign({}, record);
                var endYear = typeof record.endDate === 'string'
                    ? parseInt(record.endDate.slice(0, 4), 10) : null;
                if (typeof endYear === 'number' && isFinite(endYear) && endYear > year) {
                    projected.endDate = null;
                    projected.canEnd = false;
                }
                projected.snapshotYear = year;
                return projected;
            });
        }
        var html = '';
        var facilityJobs = _facilityJobsHtml(characterId, year);
        if (records.length === 0) {
            if (!facilityJobs) html += _empty('No employment history recorded.');
        } else {
            for (var i = 0; i < records.length; i++) {
                html += _employmentRowHtml(records[i]);
            }
        }
        html += facilityJobs;
        html += '<div class="character-tab-actions">' +
            '<button type="button" class="character-tab-btn" data-action="add-employment">+ Add Employment</button>' +
            '</div>' +
            _note('Self-employed work is recorded here without an employer. A work location is required so Settlement can count the person in the correct place. Recorded self-employed income is kept separate from employee wages.');
        return html;
    }

    function _employmentLocationOptionsHtml(selectedId) {
        var LQ = window.LocationQueries;
        if (!LQ || typeof LQ.getAllPlaces !== 'function'
            || typeof LQ.getRootPlaces !== 'function'
            || typeof LQ.getPlacesByParent !== 'function') return '';
        var allPlaces = LQ.getAllPlaces({ includeDeprecated: false }) || [];
        var visited = Object.create(null);
        var html = '<option value="">Select work location</option>';

        function sortPlaces(places) {
            return (places || []).slice().sort(function (a, b) {
                return String(a.displayName || a.name || a.id)
                    .localeCompare(String(b.displayName || b.name || b.id));
            });
        }

        function appendBranch(place, depth) {
            if (!place || !_hasId(place.id) || visited[place.id]) return;
            visited[place.id] = true;
            var name = place.displayName || place.name || place.id;
            var prefix = depth > 0 ? new Array(depth + 1).join('— ') : '';
            html += '<option value="' + _esc(place.id) + '"' +
                (place.id === selectedId ? ' selected' : '') + '>' +
                _esc(prefix + name) + '</option>';
            var children = sortPlaces(LQ.getPlacesByParent(place.id, { includeDeprecated: false }));
            for (var i = 0; i < children.length; i++) appendBranch(children[i], depth + 1);
        }

        var roots = sortPlaces(LQ.getRootPlaces({ includeDeprecated: false }));
        for (var i = 0; i < roots.length; i++) appendBranch(roots[i], 0);
        // Keep orphaned/imported places selectable rather than silently
        // hiding them when their parent reference is missing.
        var remaining = sortPlaces(allPlaces);
        for (var j = 0; j < remaining.length; j++) appendBranch(remaining[j], 0);
        return html;
    }

    function _employmentTypeOptionsHtml() {
        var types = [
            ['full_time', 'Full-time'],
            ['part_time', 'Part-time'],
            ['casual', 'Casual'],
            ['seasonal', 'Seasonal'],
            ['contract', 'Contract'],
            ['self_employed', 'Self-employed'],
            ['internship', 'Internship'],
            ['apprenticeship', 'Apprenticeship'],
            ['unspecified', 'Unspecified']
        ];
        return types.map(function (item) {
            return '<option value="' + item[0] + '">' + item[1] + '</option>';
        }).join('');
    }

    function _onAddEmployment(characterId) {
        var CC = _commands();
        if (!CC || typeof CC.addEmploymentRecord !== 'function') {
            _toast('Employment commands are not available.', 'error'); return;
        }
        if (typeof window.openModal !== 'function') {
            _toast('Modal system is not loaded.', 'error'); return;
        }
        var locationOptions = _employmentLocationOptionsHtml(null);
        if (!locationOptions) {
            _toast('Location data is not available. A work location is required for self-employment.', 'error');
            return;
        }
        var year = null;
        try { year = typeof window.getCurrentYear === 'function' ? window.getCurrentYear() : null; }
        catch (e) { year = null; }
        if (!Number.isInteger(year)) year = new Date().getFullYear();
        var content = '' +
            '<div class="character-tab-field"><label class="character-tab-field__label">Employment type</label>' +
                '<select id="skills-employment-type" class="character-tab-input">' + _employmentTypeOptionsHtml() + '</select></div>' +
            '<div class="character-tab-field"><label class="character-tab-field__label">Role / work description</label>' +
                '<input id="skills-employment-role" class="character-tab-input" type="text" placeholder="e.g. Carpenter, physician, tutor"></div>' +
            '<div class="character-tab-field"><label class="character-tab-field__label">Employer name (not required for self-employment)</label>' +
                '<input id="skills-employment-employer" class="character-tab-input" type="text"></div>' +
            '<div class="character-tab-field"><label class="character-tab-field__label">Work location (required for self-employment)</label>' +
                '<select id="skills-employment-location" class="character-tab-input">' + locationOptions + '</select></div>' +
            '<div class="character-tab-field"><label class="character-tab-field__label">Start date</label>' +
                '<input id="skills-employment-start" class="character-tab-input" type="date" value="' + _esc(String(year) + '-01-01') + '"></div>' +
            '<div class="character-tab-field"><label class="character-tab-field__label">Annual salary / income (optional, G per year)</label>' +
                '<input id="skills-employment-salary" class="character-tab-input" type="number" min="0" step="0.01"></div>' +
            '<div class="character-tab-field"><label class="character-tab-field__label">Currency</label>' +
                '<input id="skills-employment-currency" class="character-tab-input" type="text" value="G" readonly></div>' +
            '<div class="character-tab-field"><label class="character-tab-field__label">Notes</label>' +
                '<textarea id="skills-employment-notes" class="character-tab-input" rows="2"></textarea></div>';

        window.openModal({
            titleHtml: 'Add Employment',
            contentHtml: content,
            confirmText: 'Save Employment',
            cancelText: 'Cancel',
            onConfirm: function (modalEl) {
                var type = modalEl.querySelector('#skills-employment-type').value;
                var employerName = modalEl.querySelector('#skills-employment-employer').value.trim();
                var workLocationId = modalEl.querySelector('#skills-employment-location').value || null;
                var startDate = modalEl.querySelector('#skills-employment-start').value;
                var salaryRaw = modalEl.querySelector('#skills-employment-salary').value;
                var salary = salaryRaw === '' ? null : Number(salaryRaw);
                if (type === 'self_employed' && !workLocationId) {
                    _toast('Select where the self-employed work takes place.', 'error'); return false;
                }
                if (type !== 'self_employed' && !employerName) {
                    _toast('Enter an employer name for this employment record.', 'error'); return false;
                }
                if (!startDate) {
                    _toast('Enter a valid employment start date.', 'error'); return false;
                }
                var record = {
                    id: 'employment-' + characterId + '-' + Date.now(),
                    employmentType: type,
                    employerId: null,
                    employerName: type === 'self_employed' ? null : employerName,
                    workLocationId: workLocationId,
                    roleName: modalEl.querySelector('#skills-employment-role').value.trim() || null,
                    startDate: startDate,
                    endDate: null,
                    salary: salary,
                    currency: 'G',
                    notes: modalEl.querySelector('#skills-employment-notes').value || ''
                };
                var result = CC.addEmploymentRecord(characterId, record);
                if (!result || result.success !== true) {
                    _toast('Could not add employment: ' + (result && result.reason ? result.reason : 'unknown error'), 'error');
                    return false;
                }
                _persistAndWarn('Employment record added.');
                _refresh();
            }
        });
    }

    function _onEndEmployment(characterId, btn) {
        var CC = _commands();
        var id = btn.getAttribute('data-employment-id');
        if (!CC || typeof CC.endEmploymentRecord !== 'function' || !_hasId(id)) {
            _toast('Employment end command is unavailable.', 'error'); return;
        }
        var year = typeof window.getCurrentYear === 'function' ? window.getCurrentYear() : null;
        if (!Number.isInteger(year)) year = new Date().getFullYear();
        var endDate = String(year).padStart(4, '0') + '-12-31';
        var result = CC.endEmploymentRecord(characterId, id, endDate);
        if (!result || result.success !== true) {
            _toast('Could not end employment: ' + (result && result.reason ? result.reason : 'unknown error'), 'error');
            return;
        }
        _persistAndWarn('Employment record ended.');
        _refresh();
    }

    function _onRemoveEmployment(characterId, btn) {
        var CC = _commands();
        var id = btn.getAttribute('data-employment-id');
        if (!CC || typeof CC.removeEmploymentRecord !== 'function' || !_hasId(id)) {
            _toast('Employment removal command is unavailable.', 'error'); return;
        }
        var remove = function () {
            var result = CC.removeEmploymentRecord(characterId, id);
            if (!result || result.success !== true) {
                _toast('Could not remove employment: ' + (result && result.reason ? result.reason : 'unknown error'), 'error');
                return;
            }
            _persistAndWarn('Employment record removed.');
            _refresh();
        };
        if (typeof window.confirmDialog === 'function') {
            window.confirmDialog('Remove this employment record permanently?', 'Remove Employment', remove);
        } else if (window.confirm && window.confirm('Remove this employment record permanently?')) {
            remove();
        }
    }

    // =========================================================================
    // 7. EDUCATION SECTION
    // =========================================================================

    function _educationRowHtml(e) {
        var status;
        if (e.graduated === true || e.status === 'graduated') {
            status = 'Graduated ' + _year(e.graduationYear) +
                ((e.grantedRoleName || e.grantedRole) ? ' as ' + (e.grantedRoleName || e.grantedRole) : '');
        } else if (e.withdrawn === true) {
            status = 'Withdrew ' + _year(e.withdrawnYear) +
                (e.withdrawnReason ? ' (' + e.withdrawnReason + ')' : '');
        } else {
            status = 'Enrolled ' + _year(e.enrollmentYear);
        }

        return '' +
            '<div class="character-tab-rank-row">' +
                '<div class="character-tab-rank-main">' +
                    '<span class="character-tab-rank-name">' +
                        _esc(e.institutionName) +
                    '</span>' +
                    (e.institutionType
                        ? '<span class="character-tab-note">' +
                            _esc(e.institutionType) +
                          '</span>'
                        : '') +
                '</div>' +
                '<div class="character-skills-muted-small">' +
                    _esc(status) +
                '</div>' +
            '</div>';
    }

    function _educationHistoryRowHtml(e) {
        var status;
        if (typeof e.graduationYear === 'number') {
            status = 'Graduated ' + _year(e.graduationYear) +
                (e.grantedRoleName ? ' as ' + e.grantedRoleName : '');
        } else if (typeof e.withdrawalYear === 'number' || typeof e.withdrawnYear === 'number') {
            status = 'Withdrew ' + _year(
                typeof e.withdrawalYear === 'number' ? e.withdrawalYear : e.withdrawnYear
            ) + (e.withdrawnReason ? ' (' + e.withdrawnReason + ')' : '');
        } else {
            status = 'Attended from ' + _year(e.enrolledYear);
        }

        return '' +
            '<div class="character-tab-rank-row">' +
                '<div class="character-tab-rank-main">' +
                    '<span class="character-tab-rank-name">' +
                        _esc(e.institutionName || e.institutionId || 'Unknown institution') +
                    '</span>' +
                '</div>' +
                '<div class="character-skills-muted-small">' +
                    _esc(status) +
                '</div>' +
            '</div>';
    }

    function _bodyEducation(model) {
        var html = '';

        if (!model.education) {
            if (model.historicalSnapshot) {
                html += _unavailable('Education history is unavailable for this year; no complete selected-year education projection is connected.');
            } else {
                var err = model.errors && model.errors.education
                    ? model.errors.education : 'unknown error';
                html += _unavailable('Enrollments could not be loaded: ' + err);
            }
        } else if (model.education.length === 0) {
            html += _empty('No education enrollments recorded.');
        } else {
            for (var i = 0; i < model.education.length; i++) {
                html += _educationRowHtml(model.education[i]);
            }
        }

        if (model.educationHistory && model.educationHistory.length > 0) {
            html += '<div class="character-tab-subhead">History</div>';
            for (var j = 0; j < model.educationHistory.length; j++) {
                html += _educationHistoryRowHtml(model.educationHistory[j]);
            }
        }

        html += _readonlyNote(
            'Education enrollments are managed via the Education Manager. ' +
            'Edit enrollments, curriculum, and graduation there.'
        );

        return html;
    }

    // =========================================================================
    // 7. SUBJECT PROGRESS SECTION
    // =========================================================================

    function _subjectProgressRowHtml(p) {
        var lastLine = '';
        if (typeof p.lastStudied === 'number') {
            lastLine = 'Last studied ' + _year(p.lastStudied);
        }

        return '' +
            '<div class="character-tab-rank-row">' +
                '<div class="character-tab-rank-main">' +
                    '<span class="character-tab-rank-name">' +
                        _esc(p.name) +
                    '</span>' +
                    '<span class="character-skills-accent-small">' +
                        _esc(p.level + '%') +
                    '</span>' +
                    '<span class="character-tab-note">' +
                        _esc(p.tierLabel) +
                    '</span>' +
                '</div>' +
                (lastLine
                    ? '<div class="character-skills-muted-tiny">' +
                        _esc(lastLine) +
                      '</div>'
                    : '') +
            '</div>';
    }

    function _bodySubjectProgress(model) {
        if (!model.subjectProgress) {
            if (model.historicalSnapshot) {
                return _unavailable('Subject progress history is unavailable for this year; no dated subject-progress projection exists.');
            }
            var err = model.errors && model.errors.subjectProgress
                ? model.errors.subjectProgress : 'unknown error';
            return _unavailable('Subject progress could not be loaded: ' + err);
        }
        if (model.subjectProgress.length === 0) {
            return _empty('No subject progress recorded.') +
                _readonlyNote('Subject progress is advanced by the education pipeline.');
        }

        var html = '';
        for (var i = 0; i < model.subjectProgress.length; i++) {
            html += _subjectProgressRowHtml(model.subjectProgress[i]);
        }
        html += _readonlyNote(
            'Subject progress is advanced by the education pipeline. ' +
            'To adjust proficiency, edit the corresponding profession or ' +
            're-enrol the character via the Education Manager.'
        );
        return html;
    }

    // =========================================================================
    // 8. APPRENTICESHIP SECTION
    // =========================================================================

    function _apprenticeRowHtml(a) {
        var stage = a.stage && typeof a.stage === 'object'
            ? a.stage.name : '';
        var since = (typeof a.startYear === 'number')
            ? 'since ' + _year(a.startYear)
            : '';

        return '' +
            '<div class="character-tab-rank-row">' +
                '<div class="character-tab-rank-main">' +
                    '<span class="character-tab-rank-name">' +
                        _esc(a.apprenticeName) +
                    '</span>' +
                    '<span class="character-tab-note">' +
                        _esc(a.roleName || '') +
                    '</span>' +
                    '<span class="character-skills-accent-small">' +
                        _esc(a.skillLevel + '%') +
                    '</span>' +
                    (stage
                        ? '<span class="character-tab-note">' + _esc(stage) + '</span>'
                        : '') +
                '</div>' +
                (since
                    ? '<div class="character-skills-muted-tiny">' +
                        _esc(since) +
                      '</div>'
                    : '') +
            '</div>';
    }

    function _bodyApprenticeship(model) {
        var a = model.apprenticeship;
        if (!a) {
            var err = model.errors && model.errors.apprenticeship
                ? model.errors.apprenticeship : 'unknown error';
            return _unavailable('Apprenticeship could not be loaded: ' + err);
        }
        if (a.available === false) {
            return _unavailable(
                a.reason
                || 'The apprenticeship domain is not loaded on this page. ' +
                   'Use the Apprenticeship Manager to view or edit training.'
            );
        }

        var html = '';

        if (a.master) {
            html += '<div class="character-tab-subhead">Master</div>';
            html += _apprenticeRowHtml({
                apprenticeName: a.master.masterName,
                roleName: a.master.roleName,
                skillLevel: a.master.skillLevel,
                stage: a.master.stage,
                startYear: a.master.startYear
            });
        }

        if (Array.isArray(a.apprentices) && a.apprentices.length > 0) {
            html += '<div class="character-tab-subhead">Apprentices</div>';
            for (var i = 0; i < a.apprentices.length; i++) {
                html += _apprenticeRowHtml(a.apprentices[i]);
            }
        }

        if (!a.master && (!a.apprentices || a.apprentices.length === 0)) {
            html += _empty('No apprenticeship relationships recorded.');
        }

        return html + '<div class="character-tab-actions">' +
            '<button type="button" class="character-tab-btn" data-action="assign-master">' +
                '+ Apprentice to a master</button>' +
            '<button type="button" class="character-tab-btn" data-action="take-apprentice">' +
                '+ Take an apprentice</button>' +
        '</div>' +
        _note('A master needs a profession at skill 51% or higher.');
    }

    // =========================================================================
    // 9. TRAITS SECTION
    // =========================================================================

    function _bodyTraits(model) {
        if (!model.traits) {
            if (model.historicalSnapshot) {
                return _unavailable('Trait history is unavailable for this year; no dated trait projection exists.');
            }
            var err = model.errors && model.errors.traits
                ? model.errors.traits : 'unknown error';
            return _unavailable('Traits could not be loaded: ' + err);
        }

        var html = '';

        if (model.traits.length === 0) {
            html += _empty('No traits recorded.');
        } else {
            html += '<div class="character-skills-chip-row">';
            for (var i = 0; i < model.traits.length; i++) {
                var t = model.traits[i];
                html += '<span class="character-tab-btn-small" ' +
                    'class="character-skills-static">' +
                    _esc(t) +
                    '<button type="button" class="character-tab-btn-small danger" ' +
                        'class="character-skills-chip-suffix" ' +
                        'data-action="remove-trait" ' +
                        'data-trait-id="' + _esc(t) + '" ' +
                        'aria-label="Remove trait">' +
                        _esc('\u00D7') +
                    '</button>' +
                '</span>';
            }
            html += '</div>';
        }

        var canAddTrait = (typeof (window.CharacterCommands || {}).addTrait === 'function');
        var addAttrs = canAddTrait
            ? ''
            : ' disabled title="addTrait command is required"';

        html += '<div class="character-tab-actions">' +
            '<button type="button" class="character-tab-btn" ' +
                'data-action="add-trait"' + addAttrs + '>' +
                '+ Add Trait' +
            '</button>' +
        '</div>';

        html += _readonlyNote(
            'Traits can also be edited from the Identity tab. The two ' +
            'surfaces write through the same command.'
        );

        return html;
    }

    // =========================================================================
    // 10. RENDER
    // =========================================================================

    function renderSkillsTab(container, context) {
        if (!container) return;
        if (!context || !_hasId(context.characterId)) {
            container.innerHTML = _empty('No character selected.');
            return;
        }

        var VM = window.CharacterViewModels;
        if (!VM || typeof VM.buildSkillsModel !== 'function') {
            container.innerHTML = _unavailable(
                'CharacterViewModels.buildSkillsModel is not loaded; ' +
                'cannot render the Skills tab.'
            );
            return;
        }

        var model;
        var snapshotYear = typeof window.getCurrentYear === 'function'
            ? window.getCurrentYear() : null;
        try { model = VM.buildSkillsModel(context.characterId, snapshotYear); }
        catch (e) { model = null; }

        if (!model) {
            container.innerHTML = _unavailable('Character could not be loaded.');
            return;
        }

        var body = '';
        body += _sectionHtml(SECTIONS[0], _bodyLiteracy(model));
        body += _sectionHtml(SECTIONS[1], _bodyProfessions(model));
        body += _sectionHtml(SECTIONS[2], _bodyEmployment(context.characterId));
        body += _sectionHtml(SECTIONS[3], _bodyEducation(model));
        body += _sectionHtml(SECTIONS[4], _bodySubjectProgress(model));
        body += _sectionHtml(SECTIONS[5], _bodyApprenticeship(model));
        body += _sectionHtml(SECTIONS[6], _bodyTraits(model));

        container.innerHTML = body;
        // The pane survives tab switches while its children are replaced.
        // Keep the delegated listener singular and refresh its context.
        container.__characterSkillsContext = {
            characterId: context.characterId,
            model: model
        };
        _wire(container, context.characterId, model);
    }

    // =========================================================================
    // 11. WIRING
    // =========================================================================

    function _wire(container, characterId, model) {
        var headers = container.querySelectorAll('.character-tab-section__header');
        for (var i = 0; i < headers.length; i++) {
            headers[i].addEventListener('click', _onToggleSection);
        }

        if (container.__characterSkillsClickHandlerInstalled === true) return;
        container.__characterSkillsClickHandlerInstalled = true;
        container.addEventListener('click', function (e) {
            var btn = e.target.closest
                ? e.target.closest('[data-action]')
                : null;
            if (!btn || !container.contains(btn)) return;
            var action = btn.getAttribute('data-action');
            if (!action) return;
            if (action === 'toggle-section') return;
            if (btn.disabled) return;
            var context = container.__characterSkillsContext;
            if (!context || !_hasId(context.characterId)) return;
            e.preventDefault();
            _dispatchAction(
                action,
                btn,
                context.characterId,
                container,
                context.model
            );
        });
    }

    function _onToggleSection(e) {
        var btn = e.currentTarget;
        if (!btn) return;
        var key = btn.getAttribute('data-section-key');
        if (!_hasId(key)) return;
        var section = btn.parentNode;
        if (!section) return;
        var isExpanded = section.classList.contains('is-expanded');
        if (isExpanded) {
            section.classList.remove('is-expanded');
            btn.setAttribute('aria-expanded', 'false');
            var icon = btn.querySelector('.character-tab-section__toggle');
            if (icon) icon.textContent = '\u25B6';
            _setCollapsed(key, true);
        } else {
            section.classList.add('is-expanded');
            btn.setAttribute('aria-expanded', 'true');
            var icon2 = btn.querySelector('.character-tab-section__toggle');
            if (icon2) icon2.textContent = '\u25BC';
            _setCollapsed(key, false);
        }
    }

    function _dispatchAction(action, btn, characterId, container, model) {
        switch (action) {
            case 'toggle-literacy':
                _onToggleLiteracy(characterId, model); return;
            case 'assign-master':
                _onApprenticeship(characterId, false); return;
            case 'take-apprentice':
                _onApprenticeship(characterId, true); return;
            case 'set-profession-level':
                _onSetProfessionLevel(characterId, btn); return;
            case 'set-literacy-level':
                _onSetLiteracyLevel(container, characterId); return;
            case 'add-profession':
                _onAddProfession(characterId); return;
            case 'add-employment':
                _onAddEmployment(characterId); return;
            case 'end-employment':
                _onEndEmployment(characterId, btn); return;
            case 'remove-employment':
                _onRemoveEmployment(characterId, btn); return;
            case 'remove-profession':
                _onRemoveProfession(characterId, btn); return;
            case 'set-primary':
                _onSetPrimary(characterId, btn); return;
            case 'add-specialization':
                _onAddSpecialization(characterId, btn, model); return;
            case 'add-trait':
                _onAddTrait(characterId); return;
            case 'remove-trait':
                _onRemoveTrait(characterId, btn); return;
            default:
                if (typeof console !== 'undefined' && console.warn) {
                    console.warn('[skills-tab] unknown action: ' + action);
                }
        }
    }

    // =========================================================================
    // 12. ACTION IMPLEMENTATIONS — LITERACY
    // =========================================================================

    function _onToggleLiteracy(characterId, model) {
        var CC = _commands();
        if (!CC || typeof CC.setLiterate !== 'function') {
            _toast('setLiterate is not available.', 'error'); return;
        }
        var literate = !!(model.literacy && model.literacy.isLiterate);
        var level = (model.literacy && model.literacy.literacyLevel) || 0;
        // The level and the flag move together: 30 is the literacy threshold.
        _applyLiteracyLevel(characterId,
            literate ? 0 : Math.max(level, 30));
    }

    function _onSetLiteracyLevel(container, characterId) {
        var input = container.querySelector('[data-field="literacy-level"]');
        var level = input ? Number(input.value) : NaN;
        if (!input || input.value === '' || !Number.isInteger(level) ||
            level < 0 || level > 100) {
            _toast('Enter a whole number from 0 to 100.', 'error'); return;
        }
        _applyLiteracyLevel(characterId, level);
    }

    function _applyLiteracyLevel(characterId, level) {
        var CC = _commands();
        var r = CC.ensureSubjectProgress(characterId, 'literacy',
            { level: level, type: 'subject', source: 'manual' });
        if (r && r.success === true) {
            r = CC.updateSubjectProgress(characterId, 'literacy', { level: level });
        }
        if (r && r.success === true) {
            r = CC.setLiterate(characterId, level >= 30);
        }
        if (!r || r.success !== true) {
            _toast('Failed: ' + (r && r.reason ? r.reason : 'unknown'), 'error');
            return;
        }
        _persistAndWarn('Literacy set to ' + level + '%.');
        _refresh();
    }

    // =========================================================================
    // 13. ACTION IMPLEMENTATIONS — PROFESSIONS
    // =========================================================================

    function _onSetProfessionLevel(characterId, btn) {
        var CC = _commands();
        var id = btn.getAttribute('data-profession-id');
        var current = (CC.getProfessions(characterId) || []).filter(function (p) {
            return p.id === id;
        })[0];
        if (!current) return;
        window.openModal({
            titleHtml: 'Set skill: ' + _esc(current.name || id),
            contentHtml: '<label class="character-tab-field__label" for="skills-level">Skill (0\u2013100)</label>' +
                '<input type="number" id="skills-level" class="character-tab-input" min="0" max="100" ' +
                'value="' + _esc(current.skillLevel || 0) + '">',
            confirmText: 'Save',
            cancelText: 'Cancel',
            onConfirm: function (modal) {
                var raw = modal.querySelector('#skills-level').value;
                var r = CC.updateProfession(characterId, id,
                    { skillLevel: raw === '' ? NaN : Number(raw) });
                if (!r || r.success !== true) {
                    _toast('Failed: ' + (r && r.reason ? r.reason : 'unknown'), 'error');
                    return false;
                }
                _persistAndWarn('Skill updated.');
                _refresh();
            }
        });
    }

    function _onApprenticeship(characterId, asMaster) {
        if (typeof window.openCharacterSelector !== 'function' ||
            typeof window.openCreateApprenticeshipModal !== 'function' ||
            !window.ApprenticeshipQueries) {
            _toast('Apprenticeship tools are not available.', 'error'); return;
        }
        function teaches(id) {
            return window.ApprenticeshipQueries.getTeachableSkills(id).length > 0;
        }
        if (asMaster && !teaches(characterId)) {
            _toast('Needs a profession at skill 51% or higher to teach.', 'error'); return;
        }
        var options = {
            title: asMaster ? 'Select Apprentice' : 'Select Master',
            targetId: characterId,
            excludeIds: [characterId],
            onSelect: function (selected) {
                var self = window.getCharacterById(characterId);
                var other = window.getCharacterById(selected.id);
                window.openCreateApprenticeshipModal(
                    asMaster ? self : other, asMaster ? other : self,
                    function () { _refresh(); });
            }
        };
        if (!asMaster) {
            options.allowedIds = window.getCharacters()
                .filter(function (c) { return c.id !== characterId && teaches(c.id); })
                .map(function (c) { return c.id; });
        }
        window.openCharacterSelector(options);
    }

    function _roleOptionsHtml(selectedId) {
        if (typeof window.getRoles !== 'function') return '';
        var roles;
        try { roles = window.getRoles(); }
        catch (e) { roles = null; }
        if (!Array.isArray(roles) || roles.length === 0) return '';

        var sorted = roles.slice().sort(function (a, b) {
            return String(a.name || '').localeCompare(String(b.name || ''));
        });

        var html = '';
        for (var i = 0; i < sorted.length; i++) {
            var r = sorted[i];
            if (!r || !_hasId(r.id)) continue;
            var selected = (r.id === selectedId) ? ' selected' : '';
            html += '<option value="' + _esc(r.id) + '"' + selected + '>' +
                _esc(r.name || r.id) + '</option>';
        }
        return html;
    }

    function _onAddProfession(characterId) {
        var CC = _commands();
        if (!CC || typeof CC.addProfession !== 'function') {
            _toast('addProfession is not available.', 'error'); return;
        }
        if (typeof window.openModal !== 'function') {
            _toast('Modal system is not loaded.', 'error'); return;
        }

        var optionsHtml = _roleOptionsHtml(null);
        if (!optionsHtml) {
            _toast('No roles yet. Create one in Role Manager first.',
                   'error');
            return;
        }

        var currentYear = 0;
        try { currentYear = window.getCurrentYear(); }
        catch (e) { currentYear = 0; }

        var content = '' +
            '<div class="character-tab-field">' +
                '<label class="character-tab-field__label">Role</label>' +
                '<select id="skills-add-role" class="character-tab-input">' +
                    optionsHtml +
                '</select>' +
            '</div>' +
            '<div class="character-tab-field">' +
                '<label class="character-tab-field__label">Skill Level (0–100)</label>' +
                '<input type="number" id="skills-add-skill" class="character-tab-input" ' +
                    'value="10" min="0" max="100">' +
            '</div>' +
            '<div class="character-tab-field">' +
                '<label class="character-tab-field__label">Start Year</label>' +
                '<input type="number" id="skills-add-start" class="character-tab-input" ' +
                    'value="' + currentYear + '" min="1">' +
            '</div>' +
            '<div class="character-tab-field">' +
                '<label class="character-tab-field__label">Primary</label>' +
                '<label class="character-tab-checkbox">' +
                    '<input type="checkbox" id="skills-add-primary">' +
                    '<span>Mark as primary profession</span>' +
                '</label>' +
            '</div>' +
            '<div class="character-tab-field">' +
                '<label class="character-tab-field__label">Notes</label>' +
                '<textarea id="skills-add-notes" class="character-tab-input" rows="2"></textarea>' +
            '</div>';

        window.openModal({
            titleHtml: 'Add Profession',
            contentHtml: content,
            confirmText: 'Add',
            cancelText: 'Cancel',
            onConfirm: function (modalEl) {
                var roleSel = modalEl.querySelector('#skills-add-role');
                var roleId = roleSel ? roleSel.value : '';
                if (!_hasId(roleId)) {
                    _toast('Please select a role.', 'error'); return false;
                }

                var skillRaw = modalEl.querySelector('#skills-add-skill').value;
                var skill = parseInt(skillRaw, 10);
                if (!Number.isFinite(skill) || skill < 0 || skill > 100) {
                    _toast('Skill level must be 0–100.', 'error'); return false;
                }

                var startRaw = modalEl.querySelector('#skills-add-start').value;
                var startYear = parseInt(startRaw, 10);
                if (!Number.isFinite(startYear) || startYear < 1) {
                    _toast('Start year must be a positive integer.', 'error');
                    return false;
                }

                var primary = modalEl.querySelector('#skills-add-primary').checked;
                var notes = modalEl.querySelector('#skills-add-notes').value || '';

                var roleName = roleId;
                try {
                    var roles = window.getRoles();
                    for (var i = 0; i < roles.length; i++) {
                        if (roles[i] && roles[i].id === roleId) {
                            roleName = roles[i].name || roleId;
                            break;
                        }
                    }
                } catch (e) { /* use id */ }

                var r = CC.addProfession(characterId, {
                    id: roleId,
                    name: roleName,
                    skillLevel: skill,
                    startYear: startYear,
                    primary: primary,
                    notes: notes,
                    specs: []
                });
                if (!r || r.success !== true) {
                    _toast('Failed: ' + (r && r.reason ? r.reason : 'unknown'), 'error');
                    return false;
                }
                _persistAndWarn('Profession added.');
                _refresh();
            }
        });
    }

    function _onRemoveProfession(characterId, btn) {
        var CC = _commands();
        if (!CC || typeof CC.removeProfession !== 'function') {
            _toast('removeProfession is not available.', 'error'); return;
        }
        var professionId = btn.getAttribute('data-profession-id');
        if (!_hasId(professionId)) return;

        var doRemove = function () {
            var r = CC.removeProfession(characterId, professionId);
            if (!r || r.success !== true) {
                _toast('Failed: ' + (r && r.reason ? r.reason : 'unknown'), 'error');
                return;
            }
            _persistAndWarn('Profession removed.');
            _refresh();
        };

        var message = 'Remove this profession? This does not affect the ' +
                      'character\'s role history in other managers.';
        if (typeof window.confirmDialog === 'function') {
            window.confirmDialog(message, 'Remove Profession', doRemove);
        } else if (window.confirm && window.confirm(message)) {
            doRemove();
        }
    }

    function _onSetPrimary(characterId, btn) {
        var CC = _commands();
        if (!CC || typeof CC.setPrimaryProfession !== 'function') {
            _toast('setPrimaryProfession is not available.', 'error'); return;
        }
        var professionId = btn.getAttribute('data-profession-id');
        if (!_hasId(professionId)) return;

        var r = CC.setPrimaryProfession(characterId, professionId);
        if (!r || r.success !== true) {
            _toast('Failed: ' + (r && r.reason ? r.reason : 'unknown'), 'error');
            return;
        }
        _persistAndWarn('Primary profession set.');
        _refresh();
    }

    function _onAddSpecialization(characterId, btn, model) {
        var CC = _commands();
        if (!CC || typeof CC.addProfessionSpecialization !== 'function') {
            _toast('addProfessionSpecialization is not available.', 'error');
            return;
        }
        if (typeof window.openModal !== 'function') {
            _toast('Modal system is not loaded.', 'error'); return;
        }
        var professionId = btn.getAttribute('data-profession-id');
        if (!_hasId(professionId)) return;

        // Find the profession entry to show its current specs.
        var existing = null;
        if (model && Array.isArray(model.professions)) {
            for (var i = 0; i < model.professions.length; i++) {
                if (model.professions[i].id === professionId) {
                    existing = model.professions[i];
                    break;
                }
            }
        }

        var existingSpecs = existing && Array.isArray(existing.specs)
            ? existing.specs : [];
        var existingText = existingSpecs.length > 0
            ? existingSpecs.join(', ')
            : '(none)';

        var content = '' +
            '<div class="character-tab-field">' +
                '<label class="character-tab-field__label">Role</label>' +
                '<div class="character-tab-field__value">' +
                    _esc(existing ? existing.roleName : professionId) +
                '</div>' +
            '</div>' +
            '<div class="character-tab-field">' +
                '<label class="character-tab-field__label">Existing</label>' +
                '<div class="character-tab-field__value">' +
                    _esc(existingText) +
                '</div>' +
            '</div>' +
            '<div class="character-tab-field">' +
                '<label class="character-tab-field__label">New specialization</label>' +
                '<input type="text" id="skills-add-spec" class="character-tab-input" autocomplete="off">' +
            '</div>';

        window.openModal({
            titleHtml: 'Add Specialization',
            contentHtml: content,
            confirmText: 'Add',
            cancelText: 'Cancel',
            onConfirm: function (modalEl) {
                var input = modalEl.querySelector('#skills-add-spec');
                var value = input ? input.value.trim() : '';
                if (!value) {
                    _toast('Specialization is required.', 'error');
                    return false;
                }
                if (existingSpecs.indexOf(value) !== -1) {
                    _toast('Specialization already present.', 'warning');
                    return false;
                }
                var r = CC.addProfessionSpecialization(characterId, professionId, value);
                if (!r || r.success !== true) {
                    _toast('Failed: ' + (r && r.reason ? r.reason : 'unknown'), 'error');
                    return false;
                }
                _persistAndWarn('Specialization added.');
                _refresh();
            }
        });
    }

    // =========================================================================
    // 14. ACTION IMPLEMENTATIONS — TRAITS
    // =========================================================================

    function _onAddTrait(characterId) {
        var CC = _commands();
        if (!CC || typeof CC.addTrait !== 'function') {
            _toast('addTrait is not available.', 'error'); return;
        }
        if (typeof window.openModal !== 'function') {
            _toast('Modal system is not loaded.', 'error'); return;
        }

        var vocabulary = Array.isArray(window.CHARACTER_TRAIT_VALUES)
            ? window.CHARACTER_TRAIT_VALUES
            : null;
        if (!vocabulary) {
            _toast('Trait vocabulary is not loaded.', 'error'); return;
        }

        var optionsHtml = '<option value="">— Select —</option>';
        for (var i = 0; i < vocabulary.length; i++) {
            var t = vocabulary[i];
            optionsHtml += '<option value="' + _esc(t) + '">' + _esc(t) + '</option>';
        }

        var content = '' +
            '<div class="character-tab-field">' +
                '<label class="character-tab-field__label">Trait</label>' +
                '<select id="skills-add-trait" class="character-tab-input">' +
                    optionsHtml +
                '</select>' +
            '</div>';

        window.openModal({
            titleHtml: 'Add Trait',
            contentHtml: content,
            confirmText: 'Add',
            cancelText: 'Cancel',
            onConfirm: function (modalEl) {
                var sel = modalEl.querySelector('#skills-add-trait');
                var trait = sel ? sel.value : '';
                if (!trait) {
                    _toast('Please select a trait.', 'error');
                    return false;
                }
                var r = CC.addTrait(characterId, trait);
                if (!r || r.success !== true) {
                    _toast('Failed: ' + (r && r.reason ? r.reason : 'unknown'), 'error');
                    return false;
                }
                _persistAndWarn('Trait added.');
                _refresh();
            }
        });
    }

    function _onRemoveTrait(characterId, btn) {
        var CC = _commands();
        if (!CC || typeof CC.removeTrait !== 'function') {
            _toast('removeTrait is not available.', 'error'); return;
        }
        var traitId = btn.getAttribute('data-trait-id');
        if (!_hasId(traitId)) return;

        var r = CC.removeTrait(characterId, traitId);
        if (!r || r.success !== true) {
            _toast('Failed: ' + (r && r.reason ? r.reason : 'unknown'), 'error');
            return;
        }
        _persistAndWarn('Trait removed.');
        _refresh();
    }

    // =========================================================================
    // 15. REGISTRATION
    // =========================================================================

    if (window.TabManager && typeof window.TabManager.register === 'function') {
        window.TabManager.register(SCOPE, TAB_ID, renderSkillsTab);
    } else if (typeof console !== 'undefined' && console.warn) {
        console.warn(
            'character-skills-tab.js: TabManager is not available; ' +
            'the tab was not registered.'
        );
    }

    // =========================================================================
    // 16. EXPORTS
    // =========================================================================

    window.CharacterSkillsTab = {
        id: TAB_ID,
        render: renderSkillsTab
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.CharacterSkillsTab;
    }
})();
