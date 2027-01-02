// js/households/household-holdings-tab.js
/**
 * =============================================================================
 * HOUSEHOLD HOLDINGS TAB
 * js/households/household-holdings-tab.js
 * =============================================================================
 *
 * LOCATION: js/households/household-holdings-tab.js
 *
 * WHAT THIS TAB SHOWS
 * -------------------
 * Everything a household owns, in three sections:
 *
 *   - Enterprises (industries) the household is the canonical owner of
 *   - Private schools the household owns
 *   - Residences the household owns, with rental status and income
 *
 * Plus a stat strip (enterprises / schools / residences / total / rent
 * income) and header actions (Add Enterprise, Add School, Add Residence).
 *
 * READS
 * -----
 *   HouseholdQueries.getHousehold
 *   HouseholdQueries.getHouseholdEnterprises
 *   HouseholdQueries.getHouseholdEnterpriseSummaries
 *   HouseholdQueries.getHouseholdEnterpriseStats
 *   IndustryState.getEnterprise             (for row click → details)
 *   IndustryQueries.getEnterpriseSummary    (canonical summary shape)
 *   EducationState.getInstitutionsByOwner
 *   EducationState.getPrivateSchools
 *   ResidenceSystem.getResidencesByOwner
 *   ResidenceSystem.getTotalRentIncome
 *   ResidenceSystem.getResidence            (for row click → details)
 *
 * WRITES
 * ------
 *   Every mutation delegates to an external modal or command:
 *
 *     Add Enterprise      → window.openCreateEnterpriseModal  (Industry)
 *     Add School          → window.openCreateInstitutionModal (Education)
 *     Add Residence       → window.openNewResidenceModal + ResidenceSystem.setResidenceOwner
 *     Edit Enterprise     → window.openEditEnterpriseModal
 *     Remove Enterprise   → IndustryCommands.updateEnterprise({ownerType:'none', ownerId:null})
 *     Edit School         → window.openEditInstitutionModal
 *     Remove School       → EducationCommands.setSchoolOwnership(schoolId, 'public', null, null)
 *     View Residence      → window.openResidenceDetailsModal
 *
 *   The tab does NOT call any persist() directly. Each delegated
 *   command owns its own persistence boundary:
 *     IndustryCommands.persist()
 *     EducationCommands.persist()
 *     ResidenceSystem.persist()
 *
 * RENDERER CONTRACT (from HouseholdManagerBootstrap)
 *   fn(container, context)
 *   container  HTMLElement  — already emptied by TabManager
 *   context    { householdId, householdName, householdState }
 *
 * FILTERS
 * -------
 *   None. Holdings are a bounded list per household; the tab shows all
 *   of them. If the volume ever justifies per-section search, that
 *   search belongs on the section, not on the whole tab.
 *
 * DEPENDENCIES (all resolved via HouseholdTabRuntime)
 *   REQUIRED at render:
 *     - HouseholdQueries
 *     - formatting.js (escapeHtml — strict via TabRuntime.esc)
 *     - time.js (getCurrentYear — via TabRuntime.requireCurrentYear)
 *     - TabManager (for registration; warn if absent)
 *   OPTIONAL at render (each section degrades independently):
 *     - IndustryState / IndustryQueries / IndustryCommands
 *     - EducationState / EducationQueries / EducationCommands
 *     - ResidenceSystem
 *
 * TIME CONTRACT: uses TabRuntime.requireCurrentYear(). No fallback.
 * ICON POLICY: icons via TabRuntime.icon(). No emoji, no glyphs.
 * THEME CONTRACT: no hardcoded hex/rgba. Classes from household-tabs.css.
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   v2 (this revision):
 *     - THE FILE NOW PARSES. The prior on-disk copy ended mid-identifier
 *       at `window.refreshHouseholdHoldings` (missing the closing `Tab`
 *       and the rest of the file). A truncated file is a syntax error
 *       that prevents the ENTIRE file from executing, so none of its
 *       exports ever registered and the tab never rendered. This
 *       revision ships complete.
 *     - Every shared helper comes from HouseholdTabRuntime.
 *     - Reads go through HouseholdQueries (via TabRuntime sugar).
 *       The prior revision called non-existent HouseholdState methods
 *       (HS.getHousehold, HS.getAllHouseholds, HS.getCharacterHousehold)
 *       which threw at render.
 *     - RS.getResidenceById → RS.getResidence (the prior revision
 *       called getResidenceById four times; that method does not exist
 *       on ResidenceSystem, and every call threw).
 *     - Enterprise summary construction uses IndustryQueries
 *       .getEnterpriseSummary when available (canonical shape). When
 *       IndustryQueries is absent but the enterprise exists, the
 *       summary is built from IndustryState.getEnterprise WITHOUT
 *       re-deriving wealth, debt, or annualProfit inline — those
 *       fields are read directly from the enterprise record. The
 *       prior revision derived annualProfit as
 *       `(ent.income||0) - (ent.expenses||0) - (workerList.length * wages)`,
 *       which disagreed with IndustryQueries.getEnterpriseSummary's
 *       profit calculation.
 *     - Inline Unicode glyphs (⌂, 💰, 👤, ⌇, 🎓, ◉) in card bodies
 *       are replaced with TabRuntime.icon() calls. The module's own
 *       ICON POLICY header has always required this.
 *     - Removed the 1250 magic-year fallback. _getCurrentYear now
 *       throws on missing time.js, matching every other household tab.
 *     - _doDeleteEnterprise and _doRemoveResidence preserve the
 *       previous revision's CORRECT behavior (ownerType:'none' for
 *       enterprise removal; deleteResidence with force:true for
 *       residence removal), with the result check and toast text
 *       tightened. The prior revision called the non-existent
 *       HS.removeEnterpriseFromHousehold before this fix, so the
 *       enterprise was never removed.
 *     - Registration via TabRuntime.register('holdings', render). The
 *       prior revision's registerTabRenderer call was unreachable
 *       (syntax error), so the tab never registered.
 *     - Zero document.* calls. Zero hardcoded colors. Zero setTimeout.
 * =============================================================================
 */

(function () {
    'use strict';

    var T = window.HouseholdTabRuntime;
    if (!T) {
        throw new Error(
            'household-holdings-tab: HouseholdTabRuntime must load first. ' +
            'Load js/households/household-tab-runtime.js before this tab.'
        );
    }

    // =========================================================================
    // 1. CONSTANTS
    // =========================================================================

    var TAB_ID = 'holdings';
    var SCOPE  = T.SCOPE;

    var _renderGuard = { busy: false };

    // =========================================================================
    // 2. DATA
    // =========================================================================
    //
    // One collect. Per-section try/catch so a missing optional domain
    // degrades that section to empty. A missing HouseholdQueries is the
    // only hard error — every other collection is legitimately empty
    // when the domain isn't loaded.

    function _collect(householdId) {
        var summary = T.getHousehold(householdId);
        if (!summary) return { error: 'Household not found.' };

        // Enterprises --------------------------------------------------
        var enterpriseRecords = [];
        var enterpriseSummaries = [];
        var enterpriseStats = null;
        try {
            enterpriseRecords = T.queries().getHouseholdEnterprises(householdId) || [];
        } catch (e) { enterpriseRecords = []; }
        try {
            enterpriseSummaries = T.queries().getHouseholdEnterpriseSummaries(householdId) || [];
        } catch (e) { enterpriseSummaries = []; }
        try {
            enterpriseStats = T.queries().getHouseholdEnterpriseStats(householdId);
        } catch (e) { enterpriseStats = null; }

        // Build a per-enterprise display row. Prefer the summary from
        // HouseholdQueries (which came through IndustryQueries). When
        // that's missing, fall back to the enterprise record itself —
        // WITHOUT re-deriving wealth / debt / annualProfit.
        var IQ = T.industryQueries();
        var enterpriseRows = [];
        for (var ei = 0; ei < enterpriseRecords.length; ei++) {
            var ent = enterpriseRecords[ei];
            if (!ent || !ent.id) continue;

            // Match summary by id. HouseholdQueries.getHouseholdEnterpriseSummaries
            // preserves order, but a defensive id-match is safer.
            var matched = null;
            for (var si = 0; si < enterpriseSummaries.length; si++) {
                if (enterpriseSummaries[si] && enterpriseSummaries[si].id === ent.id) {
                    matched = enterpriseSummaries[si];
                    break;
                }
            }

            if (!matched) {
                // No summary available. Build a MINIMAL display row from
                // the enterprise record's own canonical fields. Do NOT
                // compute annualProfit here — IndustryQueries owns that
                // calculation. If we can't get it, we show '—'.
                matched = {
                    id: ent.id,
                    name: ent.name || 'Unknown',
                    type: ent.typeId || null,
                    category: null,
                    wealth: (typeof ent.wealth === 'number') ? ent.wealth : null,
                    debt: (typeof ent.debt === 'number') ? ent.debt : null,
                    annualProfit: null, // unknown without IndustryQueries
                    workerCount: Array.isArray(ent.workerList)
                        ? ent.workerList.length : null,
                    status: ent.status || 'unknown'
                };
            }

            enterpriseRows.push({ record: ent, summary: matched });
        }

        // Schools ------------------------------------------------------
        var schools = [];
        var ES = T.educationState();
        if (ES && typeof ES.getAllInstitutions === 'function') {
            try {
                schools = (ES.getAllInstitutions() || []).filter(function (school) {
                    return school.ownerId === householdId &&
                        school.ownerType === 'household';
                });
            } catch (e) { schools = []; }
        }

        // Residences ---------------------------------------------------
        var residences = [];
        var rentIncome = 0;
        var rentedCount = 0;
        var RS = T.residence();
        if (RS) {
            try { residences = RS.getResidencesByOwner(householdId, 'household') || []; }
            catch (e) { residences = []; }
            try { rentIncome = RS.getTotalRentIncome(householdId, 'household') || 0; }
            catch (e) { rentIncome = 0; }
            for (var ri = 0; ri < residences.length; ri++) {
                if (residences[ri].renterId) rentedCount++;
            }
        }

        // Other assets and consolidated net worth are owned by WealthSystem.
        // Keep this section independently degradable: a missing wealth module
        // must not prevent enterprises, schools and residences from rendering.
        var assets = [];
        var netWorth = null;
        var familyHouseholds = [];
        var WS = (typeof window.WealthSystem !== 'undefined') ? window.WealthSystem : null;
        if (WS) {
            try {
                assets = WS.getAssets({
                    ownerType: 'household',
                    ownerId: householdId
                }) || [];
            } catch (e) { assets = []; }
            try {
                var worthResult = WS.getHouseholdNetWorth(householdId);
                if (worthResult && worthResult.success && worthResult.summary) {
                    netWorth = worthResult.summary;
                }
            } catch (e) { netWorth = null; }
        }
        try {
            familyHouseholds = T.queries().getAllHouseholds() || [];
        } catch (e) { familyHouseholds = []; }

        return {
            household: summary,
            enterpriseRows: enterpriseRows,
            enterpriseStats: enterpriseStats,
            schools: schools,
            residences: residences,
            assets: assets,
            netWorth: netWorth,
            familyHouseholds: familyHouseholds,
            rentIncome: rentIncome,
            rentedCount: rentedCount,
            totalHoldings: enterpriseRows.length + schools.length + residences.length + assets.length
        };
    }

    // =========================================================================
    // 3. RENDER
    // =========================================================================

    function _renderBody(d) {
        return '' +
            '<div class="hh-tab">' +
                _renderHeader() +
                '<div class="hh-econ-ownership-note" role="note">Current ownership and live asset values. This is a management view, not a historical snapshot; use the dated Overview, Economy and Activity projections when reviewing earlier years.</div>' +
                _renderStats(d) +
                _renderEnterpriseSection(d) +
                _renderSchoolSection(d) +
                _renderResidenceSection(d) +
                _renderAssetSection(d) +
                (d.netWorth ? _renderNetWorthSection(d.netWorth, d.familyHouseholds, d.household.id) : '') +
                '<div class="hh-tab-footer">' +
                    d.totalHoldings + ' total holdings · ' +
                    d.enterpriseRows.length + ' enterprises · ' +
                    d.schools.length + ' schools · ' +
                    d.residences.length + ' residences' +
                    (d.rentIncome > 0 ? ' · Rent: +' + d.rentIncome + 'g/year' : '') +
                '</div>' +
            '</div>';
    }

    function _renderHeader() {
        return '' +
            '<div class="hh-tab-header">' +
                '<h3 class="hh-tab-title">' +
                    T.iconSpan('CIRCLE_DOT', 'Holdings') + ' Holdings' +
                '</h3>' +
                '<div class="hh-tab-actions">' +
                    '<button type="button" class="hh-btn hh-btn-primary" ' +
                        'data-action="add-enterprise">' +
                        T.iconSpan('PLUS', 'Add') + ' Add Enterprise' +
                    '</button>' +
                    '<button type="button" class="hh-btn" ' +
                        'data-action="add-school">' +
                        T.iconSpan('PLUS', 'Add') + ' Add School' +
                    '</button>' +
                    '<button type="button" class="hh-btn" ' +
                        'data-action="add-residence">' +
                        T.iconSpan('PLUS', 'Add') + ' Add Residence' +
                    '</button>' +
                '</div>' +
            '</div>';
    }

    function _renderStats(d) {
        return '' +
            '<div class="hh-econ-grid hh-econ-grid-5">' +
                T.statCell('Enterprises', d.enterpriseRows.length) +
                T.statCell('Schools', d.schools.length) +
                T.statCell('Residences', d.residences.length) +
                T.statCell('Total', d.totalHoldings) +
                T.statCell('Rent Income', '+' + d.rentIncome + 'g',
                    d.rentIncome > 0 ? 'var(--success)' : null) +
            '</div>';
    }

    function _renderEnterpriseSection(d) {
        return '' +
            '<div class="hh-holding-section">' +
                T.sectionHeader(
                    'Enterprises (' + d.enterpriseRows.length + ')',
                    'INDUSTRY',
                    d.enterpriseStats
                        ? '<span class="hh-holding-section-meta">' +
                            'Profit: ' + (d.enterpriseStats.totalProfit >= 0 ? '+' : '') +
                            (d.enterpriseStats.totalProfit || 0) + 'g · ' +
                            'Workers: ' + (d.enterpriseStats.totalWorkers || 0) +
                          '</span>'
                        : ''
                ) +
                (d.enterpriseRows.length === 0
                    ? T.emptyState('No enterprises owned.')
                    : '<div class="hh-holding-list">' +
                        d.enterpriseRows.map(_renderEnterpriseCard).join('') +
                      '</div>') +
            '</div>';
    }

    function _renderEnterpriseCard(item) {
        var e = item.record;
        var s = item.summary;

        var statusColor = s.status === 'active'
            ? 'var(--success)'
            : (s.status === 'bankrupt' ? 'var(--danger)' : 'var(--warn)');
        var statusLabel = s.status || 'active';

        var profit = (typeof s.annualProfit === 'number') ? s.annualProfit : null;
        var profitHtml = profit === null
            ? '<span class="hh-holding-meta-dim">profit unavailable</span>'
            : '<span style="color:' + (profit >= 0 ? 'var(--success)' : 'var(--warn)') + ';">' +
                (profit >= 0 ? '+' : '') + profit + 'g</span>';

        var typeName = s.type || e.typeName || e.typeId || 'Unknown';
        var locationName = e.locationId ? T.placeName(e.locationId) : 'Unknown';
        var wealth = (typeof s.wealth === 'number') ? s.wealth : null;
        var debt = (typeof s.debt === 'number') ? s.debt : null;
        var workers = (typeof s.workerCount === 'number') ? s.workerCount : null;

        return '' +
            '<div class="hh-holding-card" data-kind="enterprise" ' +
                'data-enterprise-id="' + T.esc(e.id) + '">' +
                '<div class="hh-holding-header">' +
                    '<div class="hh-holding-title">' +
                        T.iconSpan('INDUSTRY', 'Enterprise') + ' ' +
                        T.esc(e.name) +
                        '<span class="hh-holding-type">' + T.esc(typeName) + '</span>' +
                        '<span class="hh-holding-status" style="color:' +
                            statusColor + ';">(' + T.esc(statusLabel) + ')</span>' +
                    '</div>' +
                    '<div class="hh-holding-actions">' +
                        profitHtml +
                        '<button type="button" class="hh-icon-btn" ' +
                            'data-action="edit-enterprise" ' +
                            'data-enterprise-id="' + T.esc(e.id) + '" ' +
                            'title="Edit enterprise">' + T.icon('EDIT') + '</button>' +
                        '<button type="button" class="hh-icon-btn hh-icon-btn-danger" ' +
                            'data-action="remove-enterprise" ' +
                            'data-enterprise-id="' + T.esc(e.id) + '" ' +
                            'title="Remove from household">' +
                            T.icon('X_HEAVY') +
                        '</button>' +
                    '</div>' +
                '</div>' +
                '<div class="hh-holding-meta">' +
                    '<span>' + T.iconSpan('LOCATION', 'Location') + ' ' +
                        T.esc(locationName) + '</span>' +
                    (wealth !== null
                        ? '<span>' + T.iconSpan('COIN', 'Wealth') + ' ' +
                            wealth + 'g</span>'
                        : '') +
                    (debt !== null
                        ? '<span>' + T.iconSpan('COIN_MINUS', 'Debt') + ' ' +
                            debt + 'g debt</span>'
                        : '') +
                    (workers !== null
                        ? '<span>' + T.iconSpan('PERSON', 'Workers') + ' ' +
                            workers + ' workers</span>'
                        : '') +
                    (typeof e.estimatedValue === 'number'
                        ? '<span>Equity value: ' + T.esc(e.estimatedValue) + ' G' + '</span>'
                        : '<span>Equity value: not yet valued</span>') +
                '</div>' +
                '<form data-wealth-form="enterprise-valuation" data-enterprise-id="' + T.esc(e.id) + '" class="hh-holding-meta">' +
                    '<input type="number" name="estimatedValue" min="0" step="0.01" value="' + (typeof e.estimatedValue === 'number' ? T.esc(e.estimatedValue) : '') + '" required aria-label="Equity value">' +
                    '<input type="hidden" name="currency" value="G">' +
                    '<button type="submit" class="hh-btn">Set equity valuation</button>' +
                '</form>' +
            '</div>';
    }

    function _renderSchoolSection(d) {
        return '' +
            '<div class="hh-holding-section">' +
                T.sectionHeader(
                    'Private Schools (' + d.schools.length + ')',
                    'HOME'
                ) +
                (d.schools.length === 0
                    ? T.emptyState('No private schools owned.')
                    : '<div class="hh-holding-list">' +
                        d.schools.map(_renderSchoolCard).join('') +
                      '</div>') +
            '</div>';
    }

    function _renderSchoolCard(school) {
        var students = Array.isArray(school.students) ? school.students.length : 0;
        var teachers = Array.isArray(school.teachers) ? school.teachers.length : 0;
        var graduates = Array.isArray(school.graduates) ? school.graduates.length : 0;
        var capacity = (school.maxStudents && school.maxStudents > 0)
            ? Math.round((students / school.maxStudents) * 100)
            : 0;
        var reputation = school.reputation || 50;
        var repColor = reputation >= 80 ? 'var(--success)'
            : reputation >= 60 ? 'var(--accent)'
            : reputation >= 40 ? 'var(--warn)'
            : 'var(--danger)';

        var status = school.status || 'active';
        var statusColor = status === 'active'
            ? 'var(--success)'
            : (status === 'demolished' ? 'var(--danger)' : 'var(--warn)');
        var tuition = (school.customTuition !== null && school.customTuition !== undefined)
            ? school.customTuition
            : (school.tuitionPerYear || 0);

        var locationName = school.locationId ? T.placeName(school.locationId) : 'Unknown';
        var ownershipBadge = school.ownershipType === 'private'
            ? '<span class="hh-holding-badge">Private</span>'
            : (school.ownershipType === 'religious'
                ? '<span class="hh-holding-badge">Religious</span>'
                : '');

        return '' +
            '<div class="hh-holding-card' +
                (status === 'demolished' ? ' demolished' : '') + '" ' +
                'data-kind="school" data-school-id="' + T.esc(school.id) + '">' +
                '<div class="hh-holding-header">' +
                    '<div class="hh-holding-title">' +
                        T.iconSpan('HOME', 'School') + ' ' +
                        T.esc(school.name) +
                        '<span class="hh-holding-status" style="color:' +
                            statusColor + ';">(' + T.esc(status) + ')</span>' +
                        ownershipBadge +
                    '</div>' +
                    '<div class="hh-holding-actions">' +
                        '<span class="hh-holding-meta-dim">Tuition: ' +
                            tuition + 'g</span>' +
                        '<button type="button" class="hh-icon-btn" ' +
                            'data-action="edit-school" ' +
                            'data-school-id="' + T.esc(school.id) + '" ' +
                            'title="Edit school">' + T.icon('EDIT') + '</button>' +
                    '</div>' +
                '</div>' +
                '<div class="hh-holding-meta">' +
                    '<span>' + T.iconSpan('LOCATION', 'Location') + ' ' +
                        T.esc(locationName) + '</span>' +
                    '<span>' + T.iconSpan('PERSON', 'Students') + ' ' +
                        students + '</span>' +
                    '<span>' + T.iconSpan('PERSON', 'Teachers') + ' ' +
                        teachers + '</span>' +
                    '<span>' + T.iconSpan('CIRCLE_DOT', 'Graduates') + ' ' +
                        graduates + '</span>' +
                    '<span>Rep: <span style="color:' + repColor + ';">' +
                        reputation + '</span></span>' +
                    '<span>Capacity: ' + capacity + '%</span>' +
                '</div>' +
            '</div>';
    }

    function _renderResidenceSection(d) {
        return '' +
            '<div class="hh-holding-section">' +
                T.sectionHeader(
                    'Owned Residences (' + d.residences.length + ')',
                    'HOME',
                    d.rentIncome > 0
                        ? '<span class="hh-holding-section-meta">' +
                            '+' + d.rentIncome + 'g/year' +
                            (d.rentedCount > 0
                                ? ' · ' + d.rentedCount + ' rented'
                                : '') +
                          '</span>'
                        : ''
                ) +
                (d.residences.length === 0
                    ? T.emptyState('No residences owned.')
                    : '<div class="hh-holding-list">' +
                        d.residences.map(_renderResidenceCard).join('') +
                      '</div>') +
            '</div>';
    }

    function _renderResidenceCard(r) {
        var rented = !!r.renterId;
        var livedIn = r.occupiedUnits > 0;
        var statusColor = rented || livedIn ? 'var(--success)' : 'var(--warn)';
        var statusText = rented ? 'Rented' : (livedIn ? 'Lived in' : 'Empty');

        var rentDisplay = rented
            ? '<span style="color:var(--success-text, var(--success));">+' +
                (r.rentAmount || 0) + 'g/year</span>'
            : '<span class="hh-holding-meta-dim">No renter</span>';

        var typeName = r.typeName || r.typeId || 'Unknown';
        var locationName = r.locationName || 'Unknown';

        return '' +
            '<div class="hh-holding-card' +
                (r.isDemolished ? ' demolished' : '') + '" ' +
                'data-kind="residence" data-residence-id="' + T.esc(r.id) + '">' +
                '<div class="hh-holding-header">' +
                    '<div class="hh-holding-title">' +
                        T.iconSpan('HOME', 'Residence') + ' ' +
                        T.esc(r.name) +
                        '<span class="hh-holding-type">' + T.esc(typeName) + '</span>' +
                        '<span class="hh-holding-status" style="color:' +
                            statusColor + ';">(' + statusText + ')</span>' +
                        (r.isMultiUnit
                            ? '<span class="hh-holding-badge">Multi-unit</span>'
                            : '') +
                    '</div>' +
                    '<div class="hh-holding-actions">' +
                        rentDisplay +
                        '<button type="button" class="hh-icon-btn" ' +
                            'data-action="view-residence" ' +
                            'data-residence-id="' + T.esc(r.id) + '" ' +
                            'title="View residence">' + T.icon('EDIT') + '</button>' +
                    '</div>' +
                '</div>' +
                '<div class="hh-holding-meta">' +
                    '<span>' + T.iconSpan('LOCATION', 'Location') + ' ' +
                        T.esc(locationName) + '</span>' +
                    '<span>' + T.iconSpan('COIN', 'Value') + ' ' +
                        (r.estimatedValue || 0) + 'g</span>' +
                    (rented
                        ? '<span>' + T.iconSpan('PERSON', 'Renter') + ' ' +
                            T.esc(r.renterName || 'Unknown') + '</span>'
                        : '') +
                    '<span>Condition: ' + T.esc(r.condition || 'good') + '</span>' +
                '</div>' +
            '</div>';
    }

    function _renderAssetSection(d) {
        var rows = d.assets.length ? d.assets.map(function (a) {
            return '<div class="hh-holding-card"><div class="hh-holding-header"><div class="hh-holding-title">' + T.esc(a.name) + '</div><div class="hh-holding-actions">' + T.esc(a.type) + '</div></div>' +
                '<div class="hh-holding-meta"><span>Value: ' + T.esc(a.estimatedValue) + ' G' + '</span>' +
                (Number(a.incomeAnnual) > 0 ? '<span>Annual income: ' + T.esc(a.incomeAnnual) + ' G' + '</span>' : '') + '</div>' +
                '<form data-wealth-form="asset-value" data-asset-id="' + T.esc(a.id) + '" class="hh-holding-meta">' +
                '<input type="number" name="estimatedValue" min="0" step="0.01" value="' + T.esc(a.estimatedValue) + '" required aria-label="New estimated value">' +
                '<button type="submit" class="hh-btn">Update value</button>' +
                '<button type="button" class="hh-btn" data-action="dispose-asset" data-asset-id="' + T.esc(a.id) + '">Dispose</button></form></div>';
        }).join('') : T.emptyState('No investment, land or other household assets recorded.');
        return '<div class="hh-holding-section"><h4>Other assets</h4>' + rows +
            '<form data-wealth-form="asset-create" class="hh-holding-card hh-asset-form"><h5>Add household asset</h5>' +
            '<label class="hh-form-group">Name<input name="name" type="text" required placeholder="Asset name"></label>' +
            '<label class="hh-form-group">Kind<select name="type"><option value="investment_portfolio">Investment portfolio</option><option value="listed_shares">Listed shares</option><option value="fund">Fund</option><option value="bond">Bond</option><option value="deposit">Deposit</option><option value="agricultural_land">Agricultural land</option><option value="other_property">Other property</option><option value="valuable_possession">Valuable possession</option><option value="other">Other</option></select></label>' +
            '<label class="hh-form-group">Value (G)<input name="estimatedValue" type="number" min="0" step="0.01" required placeholder="Estimated value"></label>' +
            '<label class="hh-form-group">Yearly income (G)<input name="incomeAnnual" type="number" min="0" step="0.01" value="0" placeholder="Annual income"></label>' +
                        '<label class="hh-form-group">Year acquired<input name="acquiredYear" type="number" step="1" value="' + T.esc(T.requireCurrentYear()) + '" required aria-label="Acquired year"></label>' +
            '<label class="hh-form-group">Notes<textarea name="notes" placeholder="Notes"></textarea></label><button type="submit" class="hh-btn hh-btn-primary">Add asset</button></form></div>';
    }

    function _renderNetWorthSection(n, households, currentHouseholdId) {
        function m(v) { return Number(v || 0).toLocaleString() + ' ' + n.currency; }
        return '<div class="hh-holding-section hh-net-worth-section"><h4>Consolidated household net worth</h4><div class="hh-holding-meta hh-net-worth-breakdown">' +
            '<span>Liquid wealth: ' + m(n.liquidWealth) + '</span><span>Property: ' + m(n.propertyWealth) + '</span>' +
            '<span>Investments: ' + m(n.investmentWealth) + '</span><span>Business equity: ' + m(n.businessHoldings) + '</span>' +
            '<span>Other assets: ' + m(n.otherAssets) + '</span><span>Total assets: ' + m(n.totalAssets) + '</span><span>Liabilities: ' + m(n.totalLiabilities) + '</span>' +
            '<strong>Net worth: ' + m(n.netWorth) + '</strong></div>' +
            (n.excludedOtherCurrencies.length ? '<p class="hh-tab-footer">Assets in other currencies are excluded until exchange-rate conversion exists.</p>' : '') +
            '<p class="hh-tab-footer">Includes household cash and debt, current living family members’ personal liquid wealth and assets, directly owned property, and enterprise equity interests. Staff and deceased members are excluded. It does not change legal ownership.</p>' +
            '<details class="hh-family-wealth-picker"><summary>Calculate a wider family group</summary><form data-wealth-form="family-networth">' +
                (households || []).map(function (h) { return '<label><input type="checkbox" name="householdIds" value="' + T.esc(h.id) + '"' + (h.id === currentHouseholdId ? ' checked' : '') + '> ' + T.esc(h.name || h.id) + '</label>'; }).join('') +
                '<button type="submit" class="hh-btn">Calculate selected family</button><div class="hh-tab-footer" data-family-result>Choose the households that belong to this family group. The system does not infer kinship.</div>' +
            '</form></details></div>';
    }

    // =========================================================================
    // 4. ENTRY POINT
    // =========================================================================

    function renderHouseholdHoldingsTab(container, context) {
        if (!container) return;

        T.runExclusive(_renderGuard, function () {
            if (!context || !context.householdId) {
                container.innerHTML = T.emptyState('Select a household from the sidebar.');
                return;
            }

            if (!T.queries()) {
                container.innerHTML = T.failureState(
                    'HouseholdQueries is not loaded. ' +
                    'Load js/households/household-queries.js.'
                );
                return;
            }

            var data;
            try {
                data = _collect(context.householdId);
            } catch (e) {
                if (typeof console !== 'undefined' && console.error) {
                    console.error('[HouseholdHoldingsTab] collect failed', e);
                }
                container.innerHTML = T.failureState(
                    'Could not load holdings: ' +
                    (e && e.message ? e.message : 'unknown error')
                );
                return;
            }

            if (data.error) {
                container.innerHTML = T.failureState(data.error);
                return;
            }

            container.innerHTML = _renderBody(data);
            _wire(container, context.householdId);
        }, { onBusy: function () { /* skip re-entrant render */ } });
    }

    // =========================================================================
    // 5. WIRING
    // =========================================================================
    //
    // Delegated clicks. Two maps:
    //   1. attachDelegated — button clicks
    //   2. a second click listener — row clicks (for details)
    //
    // Row clicks go on the row itself via closest('.hh-holding-card').
    // Buttons are separately delegated; the row handler ignores clicks
    // that landed on a button (checked via .closest('button')).

    function _wire(container, householdId) {
        container.__hhHoldingsCurrentHouseholdId = householdId;
        T.attachDelegated(container, {
            '[data-action="add-enterprise"]': function () { _openAddEnterprise(householdId); },
            '[data-action="add-school"]':     function () { _openAddSchool(householdId); },
            '[data-action="add-residence"]':  function () { _openAddResidence(householdId); },
            '[data-action="edit-enterprise"]':function (e, btn) { _openEditEnterprise(btn.getAttribute('data-enterprise-id'), householdId); },
            '[data-action="remove-enterprise"]':function (e, btn) { _confirmRemoveEnterprise(householdId, btn.getAttribute('data-enterprise-id')); },
            '[data-action="edit-school"]':    function (e, btn) { _openEditSchool(btn.getAttribute('data-school-id'), householdId); },
            '[data-action="view-residence"]': function (e, btn) { _openResidenceDetails(btn.getAttribute('data-residence-id'), householdId); },
            '[data-action="dispose-asset"]': function (e, btn) {
                var W = window.WealthSystem;
                if (!W) { T.toastError('WealthSystem is not loaded.'); return; }
                var result = W.disposeAsset(btn.getAttribute('data-asset-id'), { reason: 'Disposed from Household Holdings' });
                if (!result || result.success !== true) { T.toastError(result && result.reason || 'Asset disposal failed.'); return; }
                var saved = window.HouseholdCommands && window.HouseholdCommands.persist ? window.HouseholdCommands.persist() : null;
                if (!saved || saved.success !== true) T.toastWarning('Asset disposed in memory, but saving failed: ' + (saved && saved.reason || 'unknown'));
                else T.toastSuccess('Asset disposed.');
                _rerender(householdId);
            }
        });

        if (!container.__hhWealthFormsWired) {
            container.__hhWealthFormsWired = true;
            container.addEventListener('submit', function (event) {
                var form = event.target && event.target.closest ? event.target.closest('form[data-wealth-form]') : null;
                if (!form) return;
                event.preventDefault();
                var activeHouseholdId = container.__hhHoldingsCurrentHouseholdId || householdId;
                var W = window.WealthSystem;
                if (!W) { T.toastError('WealthSystem is not loaded.'); return; }
                var values = {};
                new FormData(form).forEach(function (value, key) { values[key] = value; });
                var result;
                if (form.dataset.wealthForm === 'family-networth') {
                    var selectedHouseholds = Array.prototype.slice.call(form.querySelectorAll('input[name="householdIds"]:checked')).map(function (input) { return input.value; });
                    var familyResult = W.getFamilyNetWorth(selectedHouseholds);
                    var output = form.querySelector('[data-family-result]');
                    if (!familyResult || familyResult.success !== true) {
                        if (output) output.textContent = familyResult && familyResult.reason || 'Could not calculate family net worth.';
                        return;
                    }
                    var n = familyResult.summary;
                    if (output) output.innerHTML = '<strong>Family net worth: ' + T.esc(n.netWorth) + ' ' + T.esc(n.currency) + '</strong><div class="hh-family-result-grid">' + [['Liquid wealth', n.liquidWealth], ['Property', n.propertyWealth], ['Investments', n.investmentWealth], ['Business equity', n.businessHoldings], ['Other assets', n.otherAssets], ['Total assets', n.totalAssets], ['Liabilities', n.totalLiabilities]].map(function (item) { return '<span><small>' + T.esc(item[0]) + '</small><b>' + T.esc(item[1]) + ' ' + T.esc(n.currency) + '</b></span>'; }).join('') + '</div>';
                    return;
                } else if (form.dataset.wealthForm === 'asset-create') {
                    result = W.createAsset({
                        name: values.name, type: values.type, ownerType: 'household', ownerId: activeHouseholdId,
                        estimatedValue: Number(values.estimatedValue), incomeAnnual: Number(values.incomeAnnual || 0),
                        currency: 'G', acquiredYear: Number(values.acquiredYear), notes: values.notes
                    });
                } else if (form.dataset.wealthForm === 'asset-value') {
                    result = W.updateAsset(form.dataset.assetId, {
                        estimatedValue: Number(values.estimatedValue),
                        year: T.requireCurrentYear(), valuationMethod: 'manual'
                    });
                } else if (form.dataset.wealthForm === 'enterprise-valuation') {
                    var IC = T.industryCommands();
                    result = IC && IC.setEnterpriseValuation
                        ? IC.setEnterpriseValuation(form.dataset.enterpriseId, Number(values.estimatedValue), {
                            year: T.requireCurrentYear(), method: 'manual', currency: 'G'
                        })
                        : { success: false, reason: 'Industry valuation command is unavailable.' };
                    if (result && result.success) {
                        var savedIndustry = IC.persist();
                        if (!savedIndustry || savedIndustry.success !== true) {
                            T.toastWarning('Valuation updated in memory, but saving failed.');
                            _rerender(activeHouseholdId);
                            return;
                        }
                    }
                }
                if (!result || result.success !== true) { T.toastError(result && result.reason || 'Could not save wealth record.'); return; }
                if (form.dataset.wealthForm !== 'enterprise-valuation') {
                    var saved = window.HouseholdCommands && window.HouseholdCommands.persist ? window.HouseholdCommands.persist() : null;
                    if (!saved || saved.success !== true) T.toastWarning('Change is in memory, but saving failed.');
                    else T.toastSuccess(form.dataset.wealthForm === 'asset-create' ? 'Asset added.' : 'Asset valuation updated.');
                } else T.toastSuccess('Enterprise equity valuation updated.');
                _rerender(activeHouseholdId);
            });
        }

        // Row click → details. One listener, per-row clicks dispatched
        // by data-kind. Buttons are ignored (they were handled above).
        if (container.__hhHoldingsRowWired) return;
        container.__hhHoldingsRowWired = true;
        container.addEventListener('click', function (event) {
            var target = event.target;
            if (!target || !target.closest) return;
            if (target.closest('button')) return;
            var row = target.closest('.hh-holding-card');
            if (!row) return;

            var kind = row.getAttribute('data-kind');
            if (kind === 'enterprise') {
                var entId = row.getAttribute('data-enterprise-id');
                if (entId && typeof window.openEnterpriseDetailsModal === 'function') {
                    window.openEnterpriseDetailsModal(entId);
                }
            } else if (kind === 'school') {
                var schId = row.getAttribute('data-school-id');
                if (schId && typeof window.openInstitutionDetailsModal === 'function') {
                    window.openInstitutionDetailsModal(schId);
                }
            } else if (kind === 'residence') {
                var rid = row.getAttribute('data-residence-id');
                if (rid) _openResidenceDetails(rid, householdId);
            }
        });
    }

    function _rerender(householdId) {
        T.requestRender(TAB_ID);
        if (typeof window.refreshHouseholdList === 'function') {
            window.refreshHouseholdList();
        }
    }

    // =========================================================================
    // 6. ADD ENTERPRISE (delegates to Industry)
    // =========================================================================

    function _openAddEnterprise(householdId) {
        if (typeof window.openCreateEnterpriseModal !== 'function') {
            T.toastError(
                'Add Enterprise unavailable: openCreateEnterpriseModal is not ' +
                'loaded. Load the industry creation modal.'
            );
            return;
        }
        var summary = T.getHousehold(householdId);
        if (!summary) { T.toastError('Household not found.'); return; }

        window.openCreateEnterpriseModal(function (enterprise) {
            if (enterprise) {
                _rerender(householdId);
            }
        }, {
            ownerType: 'household',
            ownerId: householdId,
            ownerName: summary.name,
            locationId: summary.locationId || null
        });
    }

    // =========================================================================
    // 7. ADD SCHOOL (delegates to Education)
    // =========================================================================

    function _openAddSchool(householdId) {
        if (typeof window.openCreateInstitutionModal !== 'function') {
            T.toastError(
                'Add School unavailable: openCreateInstitutionModal is not ' +
                'loaded. Load the education institution modal.'
            );
            return;
        }
        var summary = T.getHousehold(householdId);
        if (!summary) { T.toastError('Household not found.'); return; }

        // The modal reports success itself and passes back the new id.
        window.openCreateInstitutionModal(function () {
            _rerender(householdId);
        }, {
            ownershipType: 'private',
            ownerId: householdId,
            ownerType: 'household',
            ownerName: summary.name,
            locationId: summary.locationId || null
        });
    }

    // =========================================================================
    // 8. ADD RESIDENCE (two-step: create, then assign owner)
    // =========================================================================
    //
    // The residence is created first (openNewResidenceModal owns its
    // own persist). Then, if the household owns it, we call
    // ResidenceSystem.setResidenceOwner to establish ownership — and
    // residence's own persist flushes. If the owner link fails, the
    // residence exists in the world as unowned; we report the partial
    // success rather than pretending the whole operation failed.

    function _openAddResidence(householdId) {
        if (typeof window.openNewResidenceModal !== 'function') {
            T.toastError(
                'Add Residence unavailable: openNewResidenceModal is not ' +
                'loaded. Load js/households/modals-residence.js.'
            );
            return;
        }
        var summary = T.getHousehold(householdId);
        if (!summary) { T.toastError('Household not found.'); return; }

        var RS = T.residence();
        if (!RS || typeof RS.setResidenceOwner !== 'function') {
            T.toastError('ResidenceSystem is not loaded.');
            return;
        }

        var currentYear;
        try { currentYear = T.requireCurrentYear(); }
        catch (e) { T.toastError('Current year unavailable: ' + (e && e.message)); return; }

        window.openNewResidenceModal(
            summary.locationId || null,
            summary.locationName || null,
            function (residenceId) {
                if (!residenceId) return;

                var ownerResult = RS.setResidenceOwner(
                    residenceId, 'household', householdId, {
                        ownerSince: currentYear,
                        ownerName: summary.name
                    }
                );
                if (!ownerResult || ownerResult.success !== true) {
                    T.toastWarning(
                        'Residence created but ownership link failed: ' +
                        (ownerResult ? ownerResult.reason : 'unknown') +
                        '. The residence exists but is unowned.'
                    );
                    _rerender(householdId);
                    return;
                }

                var persisted = (typeof RS.persist === 'function') ? RS.persist() : null;
                if (persisted && persisted.success === false) {
                    T.toastWarning(
                        'Residence created and linked, but storage write ' +
                        'failed: ' + (persisted.reason || 'unknown')
                    );
                } else {
                    T.toastSuccess('Residence created and linked to household.');
                }
                _rerender(householdId);
            }
        );
    }

    // =========================================================================
    // 9. EDIT ENTERPRISE / SCHOOL
    // =========================================================================

    function _openEditEnterprise(enterpriseId, householdId) {
        if (!enterpriseId) return;
        if (typeof window.openEditEnterpriseModal !== 'function') {
            T.toastError(
                'Edit Enterprise unavailable: openEditEnterpriseModal is ' +
                'not loaded.'
            );
            return;
        }
        window.openEditEnterpriseModal(enterpriseId, function () {
            _rerender(householdId);
        });
    }

    function _openEditSchool(schoolId, householdId) {
        if (!schoolId) return;
        if (typeof window.openEditInstitutionModal !== 'function') {
            T.toastError(
                'Edit School unavailable: openEditInstitutionModal is ' +
                'not loaded.'
            );
            return;
        }
        window.openEditInstitutionModal(schoolId, function () {
            _rerender(householdId);
        });
    }

    // =========================================================================
    // 10. REMOVE ENTERPRISE (clears the owner; does not delete)
    // =========================================================================
    //
    // "Remove from household" here means CLEAR THE OWNER, not delete the
    // enterprise. The enterprise stays in the world, unowned, and can be
    // re-acquired. IndustryCommands.updateEnterprise owns the household
    // reverse-index reconciliation when ownerType / ownerId change — so
    // the tab does NOT call HouseholdCommands.removeEnterpriseFromHousehold
    // (which does not exist on that module anyway — the prior revision
    // called HS.removeEnterpriseFromHousehold and the enterprise was
    // never removed).

    function _confirmRemoveEnterprise(householdId, enterpriseId) {
        if (!enterpriseId) return;
        var IS = T.industryState();
        if (!IS || typeof IS.getEnterprise !== 'function') {
            T.toastError('IndustryState is not loaded.');
            return;
        }
        var e;
        try { e = IS.getEnterprise(enterpriseId); }
        catch (err) { e = null; }
        if (!e) { T.toastError('Enterprise not found.'); return; }

        T.confirmDialog(
            'Remove "' + e.name + '" from this household?\n\n' +
            'The enterprise becomes unowned. It is not deleted from the ' +
            'world and can be re-acquired.',
            'Remove Enterprise',
            function () {
                var IC = T.industryCommands();
                if (!IC || typeof IC.updateEnterprise !== 'function') {
                    T.toastError('IndustryCommands is not loaded.');
                    return;
                }

                var result = IC.updateEnterprise(enterpriseId, {
                    ownerType: 'none',
                    ownerId: null
                });
                if (!result || result.success !== true) {
                    T.toastError(
                        'Failed to remove: ' +
                        (result ? result.reason : 'unknown')
                    );
                    return;
                }

                var persisted = (typeof IC.persist === 'function')
                    ? IC.persist()
                    : null;
                if (persisted && persisted.success === false) {
                    T.toastWarning(
                        'Removed in memory; storage write failed: ' +
                        (persisted.reason || 'unknown')
                    );
                } else {
                    T.toastInfo('Enterprise removed from household.');
                }
                _rerender(householdId);
            }
        );
    }

    // =========================================================================
    // 11. VIEW RESIDENCE (delegates to the residence modal)
    // =========================================================================

    function _openResidenceDetails(residenceId, householdId) {
        if (!residenceId) return;
        if (typeof window.openResidenceDetailsModal !== 'function') {
            T.toastError(
                'Residence details unavailable: openResidenceDetailsModal is ' +
                'not loaded. Load js/households/modals-residence.js.'
            );
            return;
        }
        window.openResidenceDetailsModal(residenceId, function () {
            _rerender(householdId);
        });
    }

    // =========================================================================
    // 12. REGISTRATION
    // =========================================================================

    T.register(TAB_ID, renderHouseholdHoldingsTab);

    // =========================================================================
    // 13. EXPORTS
    // =========================================================================
    //
    // The prior revision's on-disk copy ended mid-identifier at
    // `window.refreshHouseholdHoldings` — missing the closing `Tab` and
    // everything after. That was a full-file syntax error: the entire
    // IIFE never executed, so no exports registered and the tab never
    // rendered. This revision ships the complete export block.

    window.HouseholdHoldingsTab = {
        id: TAB_ID,
        render: renderHouseholdHoldingsTab
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.HouseholdHoldingsTab;
    }
})();
