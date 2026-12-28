# Maintenance Backlog

**Status note — 2026-12-28:** The reliability, manager-page, toolchain, and transaction work in PRs #3–#9 remains merged. PR #120/#121 added consolidated household wealth, recurring transfers, and employment-history services; PR #123 added recurring-payment and employment management screens and reconciled the culture-keyed Name subsystem documentation. PR #123 is merged into `main`. The latest `main` workflow passed browser storage tests and deployment, but the Node suite exposed two test-harness defects (a comment matched as executable code, and a migration harness that stubbed out the production schema normalizer); PR #124 corrects both and passed GitHub Actions run [52384986722](https://github.com/LadyBuu/Currents-V05/actions/runs/52384986722): 241/241 Node tests and 49/49 Chromium tests. The main branch remains red until the follow-up is merged. This backlog contains reported issues and follow-up requests, not a list of defects all reproduced on the current branch. Static presence of a script, tab ID, or renderer is not proof of working browser behaviour. The governing sequence is [Repository Audit and Remediation Plan](repository-audit-action-plan.md); see [Overall Systems Audit](overall-systems-audit.md) for current evidence and severity.

This file tracks known issues and follow-up work that should not be lost between maintenance passes.

## Still to do — 2026-12-28 (read this first)

Older sections below are history; where they disagree with this list, this list is current.

### Ready to fix

Found in the 2026-12-27 Character Manager pass:

- Decided 2026-12-27: the 13 minimum stays a pop-up limit for hand-picked family links; automatic births (stork, surprise babies) enforce both lower and upper parent ages.
- The pregnancy-attempt pop-up is only reachable from the childbirth death flow; only a no-conception submit has been tried.
- Character Manager button sweep (2026-12-27): tab actions, friendship ending and religion history all submitted. Surrogacy is started from the Events page only.
- Added 2026-12-27: shared picker markers/filters (`character-picker-kit.js`), surrogacy from the Family tab, apprenticeships from the Skills tab. Pickers outside Character Manager's (residence staff/owner lists, matchmaker, rank and role selects) have not been given the markers. Reported slow literacy toggle could not be reproduced.
- Fixed 2026-12-27: government department posts end on death and are removed on deletion (`government-office-release.js`); religion history Edit/Delete targeted the wrong entry when out of year order.
- Source-verified 2026-12-28: all 13 standalone HTML pages loading character mortality/lifecycle/deletion also load `government-office-release.js`. The dependency is resolved at call time, so script order is not required. Added `office-release-page-load-contract.test.js` to prevent a future page from omitting the dependency. Character Manager death/deletion has Chromium coverage; Events and Culture mortality execution is not separately browser-tested yet.
- Remaining lifecycle verification is behavioural rather than script-presence work: exercise mortality and deletion from Events and Culture in Chromium, then check any page-specific action flows that expose those operations.

Fixed 2026-12-26: Events → Educational timeline added; "Fix description" button on disasters whose description quotes a stale death toll; stale location lookups (surrogacy, adoption, events filtering), same-named places counting as one (affairs, matchmaking), unborn residents in disaster population, Diagnostics finding for contradictory death tolls.

### Needs design work first

6. Graduation transaction: needs a batch CharacterCommands operation and deferred notifications.
7. Annual Education pipeline: final save is outside the transaction boundary (depends on 6).
8. Remaining cross-domain transaction call sites need a participant audit.
9. Character Manager deep audit: first pass done 2026-12-27 (stale character cache, broken Delete and Kill, unhydrated role/rank stores, offices not released). Not yet covered: every modal submit, family/children flows, Culture and Matchmaker pages.
10. EventLog 5,000-entry retention policy; legacy/imported-world fixtures.

### Backdated disasters: remaining limits

- Later moves and biological children protect a character; later marriages or jobs do not yet.
- Structural damage still applies to what exists now, not in the disaster year.

### Needs the author's decision or data

11. Dashboard reorganisation: what should be most prominent?
12. Missing department location (`govdept_1793726612099_zrwc3r9h`): needs the affected world export.

### Presentation

13. Duplicate shared-shell CSS; numbered `*-inline-N` classes.

## Audit refresh — 2026-12-28

- **Merged:** PR #123 adds Character Manager employment-history and recurring-payment managers, Household Manager recurring-payment controls, and responsive shared modal styling. The UI calls the canonical economy services; it does not migrate professions or invent missing salaries.
- **Merged:** The Name subsystem now has a culture-keyed README. The obsolete country-keyed `name-docs.txt` is explicitly marked as legacy. The culture editor, generator, and surname-history modal were checked against selector conventions; their existing culture/character context is intentional, so no unrelated picker was inserted.
- **Current CI evidence:** On main commit `52aedca66c93ca881a9cdb81cf37f7bb8032fc8c`, deployment passed and the Chromium storage regression passed. Node reported 238/240 tests passing. The two failures were in test contracts, not production code: the Rank Manager assertion matched `saveMasterData()` inside a comment, and the migration test replaced the production schema normalizer with an identity stub while expecting its defaults. The audit branch corrects both and makes the migration test load the actual `storage-schema.js`.
- **Follow-up verification:** PR #124 passed 241/241 Node tests and 49/49 Chromium tests, including browser-driven employment creation and recurring-schedule creation with reload persistence. The recurring schedule test also verifies that creating a schedule does not create a transfer ledger entry.
- **Still open:** Shared manager-shell CSS duplication, full cross-domain transaction participant verification, legacy/imported-world integrity fixtures, EventLog retention policy, and remaining Character Manager modal/family/children/Culture/Matchmaker workflows. These are not closed by the new economy screens or the current focused browser tests.

## Open issues

### P1/P2 — Integrity diagnostics coverage is incomplete [PHASE 2 IMPLEMENTATION COMPLETE; FOLLOW-UPS OPEN]

- **Area:** Diagnostics / cross-domain data integrity
- **Status:** Phase 2 broad read-only integrity implementation is complete and rendered in Diagnostics. Legacy/imported-world verification and the EventLog archival policy remain open.
- **Evidence:** `js/core/integrity.js` was an unfinished implementation with no public API. It now exposes `window.DataIntegrity.audit()`; the Diagnostics page loads accessors and renders integrity findings separately from completeness prompts.
- **Current checks:** Duplicate/missing IDs, place hierarchy and cycles, current character locations, relationship participants, household member/department-head links, rank/role assignments, apprenticeships, and family edges.
- **Known gaps:** legacy/imported-world fixtures and a product decision on whether EventLog's 5,000-entry retention cap is sufficient for long-term archival. Government, Education, Settlement, Crime/Vendetta, Disaster and EventLog structures have explicit validators and regression fixtures.
- **Safety:** No automatic repairs are exposed. The maintenance scheduler is read-only and no longer attempts automatic repair. Existing immediate-mutation repair functions remain private until preview, domain ownership, transaction rollback, and persistence behaviour are implemented.
- **Verification:** GitHub Actions run [47584430357](https://github.com/LadyBuu/Currents-V05/actions/runs/47584430357) passed 56 Node tests and 3 Chromium browser tests.
- **Next step:** Complete the field-by-field reference inventory and add domain validators with clean, malformed, legacy, and partially missing fixtures. See [Integrity Diagnostics Contract](integrity-diagnostics-contract.md).

### P1 — Data-wipe rollback can persist partial reference cleanup [IMPLEMENTATION REMEDIATED]

- **Area:** Diagnostics / destructive data operations
- **Status:** Phase 1 accepted. Full canonical rollback and reference cleanup are implemented and covered by Node and Chromium tests.
- **Evidence:** `js/diagnostics/data-wipe.js` now snapshots the complete canonical world, restores closure-backed RelationshipState/FamilyState when present, validates recognised references, and avoids compensation after incomplete memory rollback. Domain-specific map/list references have explicit handling.
- **Verification:** The actual Diagnostics page and storage.js passed Chromium tests against a representative populated-world fixture, including successful reload persistence and injected localStorage quota failure. No user world was used.
- **Status:** Phase 1 accepted. The actual Diagnostics page and storage.js passed representative populated-fixture browser tests, including reload and injected localStorage failure. No user world was used.

### Matchmaker does not identify locations

- **Area:** Matchmaker
- **Status:** Fixed 2026-12-26. It read a partial `currentLocationId` mirror and a non-existent place name field. Browser regression added.
- **Reported behaviour:** Matchmaker is not identifying locations.
- **Next step:** Trace how Matchmaker loads, resolves, and displays location records. Check the location data source, identifier format, and any filtering or lookup logic. Reproduce the failure before changing the implementation.
- **Acceptance criteria:** Valid locations are identified and displayed consistently, and missing or invalid location references produce a clear empty/error state rather than silently disappearing.

### Shared manager-shell CSS has duplicate owners

- **Area:** Shared manager UI / CSS
- **Status:** Open
- **Reported behaviour:** Topbar baselines and related shell rules are repeated across manager stylesheets and page-specific CSS, sometimes with a second baseline appended later in the file. The final appearance depends on stylesheet order and specificity.
- **Next step:** Audit `css/common.css` and every active manager entry point. Establish one shared definition in `common.css` for the topbar, sidebar, content pane, sub-tab strip, and toolbar button primitives. Retain only genuinely different page-layout rules locally. Remove duplicate baselines rather than layering overrides.
- **Acceptance criteria:** Each shared shell component has one canonical definition; manager-specific differences are explicit, scoped modifiers; no trailing duplicate baseline blocks remain; visual behaviour is consistent across managers and themes.

### Government department references a missing location

- **Area:** Government Manager / data integrity
- **Status:** Open
- **Reported warning:** `government-state.js` reports: `department govdept_1793726612099_zrwc3r9h references missing location place_1793720585683_27cg89lg` (reported at `js/government/government-state.js:1111`).
- **Next step:** Trace the department record and location lifecycle. Determine whether the location was deleted, its ID changed, or the department retained a stale reference. Repair the underlying record and add integrity handling so this is surfaced clearly and can be prevented or repaired.
- **Acceptance criteria:** The department references a valid location, or the application presents an explicit repair path for intentionally missing locations. No silent dangling reference remains.

### Government tabs repeatedly become unavailable

- **Area:** Government Manager / tab registration and bootstrap
- **Status:** Not reproducible 2026-12-26: all five tabs activate; existing regression tests cover them.
- **Reported behaviour:** Government tabs have become unavailable again despite previous fixes. This is a recurring issue and should not be treated as an isolated visual glitch.
- **Next step:** Trace the full tab lifecycle from script loading and self-registration through bootstrap configuration, tab availability checks, and rendering. Check for load-order races, missing registrations, stale tab IDs, and errors that abort registration. Add a regression test covering the complete expected tab set.
- **Acceptance criteria:** All intended Government tabs are registered and available on every normal page load. A missing tab produces a diagnosable error, and a regression test fails if any expected tab disappears.

### Dashboard organization needs improvement

- **Area:** Main dashboard
- **Status:** Open
- **Reported request:** The dashboard needs clearer organization and a more coherent information hierarchy.
- **Next step:** Audit the current dashboard structure, grouping, navigation, visual hierarchy, spacing, and responsive behaviour. Propose a revised information architecture before changing the layout; preserve existing functionality and entry points.
- **Acceptance criteria:** Related tools and information are grouped logically, primary actions are easy to find, visual hierarchy is consistent, and the dashboard remains usable on desktop and smaller screens.

### Console message: custom SVG icon registry loaded

- **Area:** Shared icons / console diagnostics
- **Status:** Closed 2026-12-26: moved to `console.debug`.
- **Reported message:** `icons.js loaded - 105 custom SVG icons available` at `js/core/icons.js:694`.
- **Next step:** Confirm this is an intentional one-time informational startup message. If it is, keep it at an appropriate log level or remove routine console noise; if it accompanies missing or unregistered icons, investigate those separately.
- **Acceptance criteria:** Normal startup does not produce misleading warnings or unnecessary console noise, and genuine icon-loading failures remain visible.

### Disaster casualty count contradicts the description

- **Area:** Disasters / event generation and display
- **Status:** Fixed 2026-12-26. The list showed `actualDeaths` (never updated) instead of `deaths`; manual tolls now regenerate the description; character deaths are recorded separately. Old records can be corrected with the Fix description button on the disaster.
- **Reported example:** Flood `Motu1560`, Minor (severity 8), shows `Deaths: 0 / 229 (0%)`, while its description says the event claimed 18 lives.
- **Next step:** Trace how disaster casualties are generated, stored, summarized, and interpolated into descriptions. Ensure the description and casualty fields use the same authoritative value. Do not generate a narrative death toll independently from the recorded casualty count.
- **Acceptance criteria:** A disaster cannot simultaneously report zero deaths in its structured data and claim deaths in its description. Existing records with inconsistent values should be identifiable and repairable.

### Disaster deaths need manual number-or-percentage input

- **Area:** Disasters / event configuration
- **Status:** Implemented 2026-12-26. Capped at population; percentages round to the nearest person.
- **Requested behaviour:** Allow the user to set deaths manually, choosing either an absolute number of deaths or a percentage of the affected population.
- **Next step:** Add an explicit input mode (number or percentage), validate the entered value against the affected population, calculate and store a consistent absolute casualty count, and display the resulting count and percentage. Define rounding and population-change behaviour.
- **Acceptance criteria:** The user can choose either mode, enter a value, see the resulting casualty count before saving, and the saved disaster description and statistics agree. Values cannot exceed the affected population or fall below zero.

### Disaster location filters stop at type 2

- **Area:** Disasters / location selection
- **Status:** Fixed 2026-12-26. The picker assumed one location type per depth.
- **Reported behaviour:** Cascading location filters currently stop at location type 2.
- **Next step:** Trace the location hierarchy and filter construction. Make the cascading selector follow the available descendant levels dynamically rather than hard-coding a two-level limit. Preserve parent-child constraints at every level.
- **Acceptance criteria:** All supported location hierarchy levels can be selected in sequence, and each selection narrows the next level to valid descendants. The selector handles locations with fewer levels without presenting dead-end or invalid options.

### Some tabs still use the no-renderer empty state

- **Area:** Tab registration / renderer coverage
- **Status:** Open
- **Reported evidence:** A comment in the HTML says that, until the missing renderer work is completed, corresponding tabs render the `no-renderer` empty state from `_buildEmptyState` in the bootstrap.
- **Next step:** Identify every affected tab and determine whether its renderer is missing, not registered, or registered under a mismatched ID. Replace placeholder states with working renderers or clearly mark intentionally unavailable tabs. Remove stale comments once the implementation is complete.
- **Acceptance criteria:** Every tab presented as available has a functioning renderer. No user-facing tab silently falls back to the generic no-renderer state.

### Crime tab click does nothing

- **Area:** Tab interaction / Crime
- **Status:** Closed 2026-12-26: activates and renders in Chromium with a seeded settlement; not reproducible.
- **Reported behaviour:** Clicking the Crime tab produces no visible response.
- **Next step:** Trace the click event from the tab control through navigation state, tab registration, renderer invocation, and any runtime errors. Check whether the tab is disabled, has a stale ID, or is missing its handler/renderer.
- **Acceptance criteria:** Clicking Crime reliably activates and renders the Crime tab, with errors surfaced if its data cannot load. Add a regression test for tab activation.

### Education tab is not loaded

- **Area:** Tab loading / Education
- **Status:** Closed 2026-12-26: Education Manager and the Settlement Education tab load without errors in Chromium; not reproducible.
- **Reported behaviour:** The Education tab is not loaded.
- **Next step:** Trace its script inclusion, load order, registration name, bootstrap configuration, and renderer availability. Check for script errors that prevent registration.
- **Acceptance criteria:** Education is included, registered, and rendered on normal startup. Add a regression check that verifies it is present in the expected tab set.

## Follow-up maintenance

- Continue replacing generated numbered CSS classes (for example, `.gov-inline-N` and `.religion-inline-N`) with descriptive semantic classes, preserving rendered appearance.
- Audit tab JavaScript for remaining presentation styles. Tab modules should emit semantic classes and state attributes, not own visual styling.
- Check manager-specific selectors for accidental global leakage and scope them to their owning manager where necessary.
- Run browser-based visual checks across themes and responsive breakpoints after CSS ownership changes.

## CSS ownership convention

- `css/themes.css`: theme tokens, theme typography, and theme art direction.
- `css/common.css`: canonical shared application shell and components, including topbar, sidebar, content pane, sub-tab strip, toolbar buttons, forms, modals, tabs, cards, and utilities.
- Individual manager HTML files: manager-specific layout differences and domain-specific component rules, scoped to that manager.
- Tab JavaScript: semantic classes and state attributes only.



## Revalidation notes — 2026-12-05

The following older reports are not being silently treated as current confirmed defects:

- **Crime tab click does nothing:** current source contains `js/tabs/settlement-crime-tab.js` and the settlement tab wiring. This establishes source presence only; browser activation/rendering remains unverified.
- **Education tab is not loaded:** current source contains the Education Manager page and education tab modules. This establishes source presence only; browser load, registration, and rendering remain unverified.
- **Government tabs unavailable:** the current source has a Government bootstrap and tab modules, and a focused tab test exists. That test has not been executed here and does not replace browser lifecycle verification.

Keep these reports pending until reproduced or tested on the current branch. Do not close them solely because the corresponding files exist.

The backlog's CSS items are linked to Phase 6 and the dated [CSS audit](css-styling-audit.md). Disaster, Matchmaker, dashboard, and console reports have not been independently reproduced in this refresh.


### P1 — Data-wipe rollback: initial remediation committed, verification still open

- **Status:** Phase 1 accepted after Node and Chromium verification.
- **Changes:** Full canonical snapshot/restore; RelationshipState and FamilyState restoration where present; no compensating save after incomplete memory rollback; explicit durable-restoration status; recognised-reference post-validation; historical-container preservation; current-year rollback persistence.
- **Tests:** GitHub Actions passed 31 Node regression tests and 2 Chromium browser tests for commit `a4eb8d3d8e727cd57318bb44aedbc27995f601dc`. The browser tests cover the isolated wipe UI and the actual Diagnostics page/storage.js with a representative populated fixture.
- **Remaining:** No Phase 1 blocker. Broader end-to-end coverage across every manager and future schema field remains a continuing maintenance responsibility; the field policy is maintained rather than automatically generated.
- **Policy:** [Data Wipe Reference Policy](data-wipe-reference-policy.md).


### P1 — Shared transaction rollback could persist partial state

- **Status:** Fixed in `js/core/cross-domain-transaction.js`.
- **Cause:** Both persistence-failure branches attempted a compensating save even after a participant rollback failed. This could write partially restored domain state.
- **Change:** Compensating persistence now runs only when every attempted participant rollback succeeds. If rollback is incomplete, the coordinator skips the save and reports the skipped compensation in `rollbackErrors`.
- **Coverage:** Added a regression test proving that a failed participant rollback results in exactly one persistence attempt, not a second compensating write.
- **Verification:** GitHub Actions passed 31 Node regression tests and 2 Chromium browser tests for commit `a4eb8d3d8e727cd57318bb44aedbc27995f601dc`. The actual Diagnostics page and storage.js were exercised with a representative populated fixture; broader production-manager integration remains ongoing.


### P1 — Data-wipe reference inventory: source-backed gaps fixed

- **Newly identified gaps fixed:** location-keyed settlement data, culture-keyed name lists, bare location/religion associations, household enterprise/member arrays, structured character professions, `masterProfessionId`, institution-keyed education, active school rosters, enterprise ownership/workers/wages, and Education taught roles.
- **Tests:** Fixtures exercise the persisted shapes found in the domain state/command review.
- **Remaining:** Populated-world application verification. Keep the field policy updated as new persisted fields are introduced.


### P1 — Data wipe reference coverage and rollback boundary

- **Implementation status:** Complete for the source-backed fields identified in the Phase 1 inventory.
- **Additional fixes:** Settlement data keyed by location, culture name lists keyed by culture, institution-keyed character education, structured professions, Education taught roles and active rosters, household members, enterprise owners/workers/wages, and historical provenance rules.
- **Safety decision:** Character wipes are blocked when a private educational institution is character-owned. Enterprise ownership changes are recorded in history. Ambiguous `parentId` is not treated as a character pointer, preserving place hierarchy.
- **Verification:** GitHub Actions passed 31 Node regression tests and 1 Chromium browser-storage test for commit `a4eb8d3d8e727cd57318bb44aedbc27995f601dc`.
- **Status:** Phase 1 accepted. The actual Diagnostics page and storage.js were tested with a representative populated-world fixture, real localStorage persistence/reload, and injected quota failure. Broader all-domain integration remains ongoing system maintenance.


## Repository audit update — 2026-12-09

See [Repository Audit Findings — 2026-12-09](repository-audit-findings-2026-12-09.md) for the full evidence and remediation plan. The following findings were confirmed against `main` at `b8628776a8e4c3cbdd8249dfcc4f2bd96f6154f8`.

### P1 — FamilyCommands production module has a syntax error

- **Area:** Character / family commands
- **File:** `js/character/family-commands.js`, around line 855.
- **Status:** Fixed and merged into `main` via [PR #3](https://github.com/LadyBuu/Currents-V05/pull/3), merge commit `894d512e9bb8bec90d28565465f8f31222fce695`.
- **Cause:** A literal `\\n` sequence appears between object properties, producing an invalid JavaScript token. The module cannot parse and its exports are unavailable.
- **Verification:** Final PR CI run [48291334013](https://github.com/LadyBuu/Currents-V05/actions/runs/48291334013) passed both jobs; the Node suite passed 63/63 tests, including the repository-wide production syntax test.
- **Next step:** Continue with the deferred Character Manager audit when scheduled.

### P1 — Cross-tab conflict detection permits a stale pending save

- **Area:** Core storage / persistence
- **File:** `js/core/storage.js`.
- **Status:** Fixed and merged into `main` via [PR #3](https://github.com/LadyBuu/Currents-V05/pull/3), merge commit `894d512e9bb8bec90d28565465f8f31222fce695`.
- **Cause:** An external storage change is detected while local state is dirty, but the pending debounced save is not cancelled or blocked. The save path does not guard against the conflict state or compare the current stored payload before overwriting it.
- **Risk:** A stale tab can overwrite newer world data after detecting the conflict.
- **Verification:** Final PR CI run [48291334013](https://github.com/LadyBuu/Currents-V05/actions/runs/48291334013) passed Node and Chromium jobs, including the real two-tab stale-write regression. The remaining limitation is that localStorage does not provide atomic compare-and-swap, so a narrow simultaneous-writer race remains.
- **Next step:** Keep the limitation documented; no further P1 implementation is outstanding.

### P2 — Government Manager initialisation is duplicated

- **Area:** Government Manager / bootstrap
- **Files:** `GovernmentManager.html`, `js/tabs/government-manager-bootstrap.js`.
- **Status:** Fixed and merged into `main` via [PR #4](https://github.com/LadyBuu/Currents-V05/pull/4), merge commit `4ec86984cf2a3074c147943bebeccd5f57f0445e`.
- **Cause:** Storage initialisation/loading occurs before domain modules and is repeated by the later bootstrap. The first result is not retained and checked, so an unsuccessful initialisation can be followed by continued startup and duplicate hydration.
- **Change:** The page now captures the early storage initialisation result; the later bootstrap reuses it, stops visibly on failure, and does not reload the same world a second time. Added Node contract coverage and Chromium tests for normal startup/tab routing and corrupt-world startup.
- **Verification:** GitHub Actions run [48294353020](https://github.com/LadyBuu/Currents-V05/actions/runs/48294353020) passed both jobs: 64/64 Node tests and 6/6 Chromium browser tests, including real Government Manager startup, all five tab routes, and corrupt-world handling.
- **Next step:** Keep the bootstrap contract and regression coverage current when changing Government Manager load order or startup behaviour.

### P2 — Events Manager has stale/nested comments

- **Area:** Events Manager markup
- **File:** `EventsManager.html`, around lines 2430–2460.
- **Status:** Fixed and merged into `main` via [PR #5](https://github.com/LadyBuu/Currents-V05/pull/5), merge commit `456e2b08ce51cc6a4295b50d7dfe12d554161803`.
- **Cause:** Commentary claimed the Disasters renderer was missing despite the singularly named module being included. Nested HTML comments could terminate early.
- **Change:** Corrected the script/renderer explanation, updated the eight-facet count, and removed the malformed nested comment block.
- **Verification:** GitHub Actions run [48295320194](https://github.com/LadyBuu/Currents-V05/actions/runs/48295320194) passed 66/66 Node tests and 7/7 Chromium browser tests.

### P2 — Events Manager educational facet has no renderer (resolved 2026-12-26: timeline implemented)

- **Area:** Events Manager / tab renderer coverage
- **File:** `js/tabs/events-manager-bootstrap.js`.
- **Status:** Scope decision implemented and merged into `main` via [PR #5](https://github.com/LadyBuu/Currents-V05/pull/5), merge commit `456e2b08ce51cc6a4295b50d7dfe12d554161803`.
- **Cause:** The `educational` tab ID was in the known tab set but had no renderer and fell back to the generic `no-renderer` state.
- **Change:** Keep the facet catalog entry, but show a specific message explaining that the aggregate enrollment/graduation/apprenticeship timeline is deferred. The EventsQueries stub returns the same reason. Existing Education and Apprenticeship records remain owned by their domains and are not changed.
- **Verification:** GitHub Actions run [48295320194](https://github.com/LadyBuu/Currents-V05/actions/runs/48295320194) passed 66/66 Node tests and 7/7 Chromium browser tests. This is separate from the Education Manager, which remains a distinct page/subsystem.

### P2 — Production syntax and browser verification coverage is insufficient

- **Area:** CI / regression testing
- **Status:** Partially remediated and merged via PR #6, merge commit `c5c41170ff69b9303c372716d03e4ec04cb08ac6`. PR #3 added production syntax parsing for all JavaScript under `js/`. PR #6 adds Node local-script-reference checks and Chromium startup/tab-activation coverage for Household, Culture, Religion, Location, Settlement, Education, Role, and Data Manager. Government and Events have dedicated browser tests; Diagnostics has its own real-page suite.
- **Verification:** GitHub Actions run [48297438024](https://github.com/LadyBuu/Currents-V05/actions/runs/48297438024) passed 68/68 Node tests and 8/8 Chromium browser tests.
- **Remaining gaps:** Shared save/reload round trips are now covered for all eight priority managers. Character Manager remains deferred; domain-specific create/edit/delete form and command persistence is not yet comprehensively exercised. PR #7 closed the dependency/toolchain reproducibility gap.
- **Next step:** Add focused persistence tests for high-risk domain commands and forms as part of the cross-domain integration audit; keep Character Manager as a separately scheduled audit.

### P2 — Documentation phase labels need reconciliation

- **Area:** Audit governance
- **Status:** Corrected in this file: Phase 2's broad implementation is complete; legacy/imported-world fixtures and EventLog archival policy remain open. The action plan remains the work-order source of truth.
- **Next step:** Keep dated audit evidence linked from the documentation index and update phase labels when implementation status changes.

### Historical reports retained pending runtime verification

- **Crime tab click does nothing:** source module and registration are present, but browser activation/rendering has not been demonstrated in this audit. Keep pending until reproduced or tested.
- **Education tab is not loaded:** distinguish the separate Education Manager from the Events Manager's deferred `educational` facet, which now renders a read-only timeline (2026-12-26). Do not close the Education Manager report solely because its files exist.
- **Missing location-tab references and duplicate script includes:** withdrawn as false positives after inspection showed the matches were in comments/explanatory text, not active script tags. Do not treat these as defects.


## P1 reliability remediation — 2026-12-09

PR #3 is merged into `main` as `894d512e9bb8bec90d28565465f8f31222fce695`.

### P1 — FamilyCommands module parse failure [FIXED AND MERGED]

- **Area:** Character / family commands
- **File:** `js/character/family-commands.js`.
- **Change:** Replaced the malformed literal escape between export properties with a real line break.
- **Regression coverage:** `tests/production-syntax.test.js` parses every JavaScript file under `js/`.
- **Verification:** GitHub Actions run [48291334013](https://github.com/LadyBuu/Currents-V05/actions/runs/48291334013) passed both jobs; Node suite 63/63.

### P1 — Cross-tab stale write can overwrite newer world data [FIXED AND MERGED]

- **Area:** Core storage / persistence
- **File:** `js/core/storage.js`.
- **Change:** Ordinary saves compare current localStorage with the last payload observed by this tab. A mismatch blocks the save and requires explicit Reload or Keep Local; Keep Local grants a one-write override.
- **Regression coverage:** Node tests cover pending debounced saves and both conflict resolutions. Chromium test uses two real tabs to verify stale-write prevention and explicit Keep Local.
- **Verification:** GitHub Actions run [48291334013](https://github.com/LadyBuu/Currents-V05/actions/runs/48291334013) passed Node and Chromium jobs.
- **Limitation:** localStorage has no atomic compare-and-swap or multi-writer lock; a narrow race remains between comparison and write.

## P2 Government Manager bootstrap remediation — 2026-12-09

PR #4 is merged into `main` as `4ec86984cf2a3074c147943bebeccd5f57f0445e`. GitHub Actions run [48294353020](https://github.com/LadyBuu/Currents-V05/actions/runs/48294353020) passed both Node and Chromium jobs: 64/64 Node tests and 6/6 browser tests.

- **Files:** `GovernmentManager.html`, `js/tabs/government-manager-bootstrap.js`.
- **Change:** Capture the early storage result before domain state modules load; consume it in the page bootstrap; stop visibly if hydration fails; remove the duplicate later `loadMasterData()` path.
- **Regression coverage:** Node contract test verifies early initialisation order and no duplicate load. Chromium tests verify successful page startup, all five tab routes, and a visible stop when persisted data is corrupt.
- **Acceptance:** Complete. The final PR head passed both Node and Chromium jobs; no real user world or saved data was used.



## P2 Events Manager facet clarity remediation — accepted 2026-12-09

PR #5 is merged into `main` as `456e2b08ce51cc6a4295b50d7dfe12d554161803`. GitHub Actions run [48295320194](https://github.com/LadyBuu/Currents-V05/actions/runs/48295320194) passed 66/66 Node tests and 7/7 Chromium browser tests.

- **Files:** `EventsManager.html`, `js/tabs/events-manager-bootstrap.js`, `js/events/events-queries.js`.
- **Changes:** Corrected stale Disasters comments and malformed nested comments. Kept Educational in the tab catalog but explicitly marked its aggregate timeline unavailable until the Education/Apprenticeship event projection and renderer are implemented.
- **Tests:** Added `tests/events-manager-contract.test.js` and a Chromium regression in `tests/browser/data-wipe-browser.test.js`.
- **Acceptance:** Complete. No Education or Apprenticeship records were changed.


## P2 priority manager browser smoke coverage — accepted 2026-12-09

PR #6 is merged into `main` as `c5c41170ff69b9303c372716d03e4ec04cb08ac6`. GitHub Actions run [48297438024](https://github.com/LadyBuu/Currents-V05/actions/runs/48297438024) passed 68/68 Node tests and 8/8 Chromium browser tests.

- **Node contract:** `tests/manager-page-smoke-contract.test.js` verifies local script references and the Location empty-world pane-preservation contract.
- **Chromium coverage:** `tests/browser/data-wipe-browser.test.js` opens Household, Culture, Religion, Location, Settlement, Education, Role, and Data Manager pages; verifies exact tab sets; activates every declared tab; and checks uncaught page errors and failed local script responses.
- **Existing dedicated coverage:** Government and Events tab activation, plus Diagnostics persistence/integrity and failure rollback.
- **Still open:** Reproducible Playwright dependency pinning, save/reload tests across manager workflows, and Character Manager after its deferred audit.


## P2 reproducible regression toolchain — accepted 2026-12-09

PR #7 is merged into `main` as `52f642ce66b983163a8c7debf90e02f763d433d2`; GitHub Actions run [48298391087](https://github.com/LadyBuu/Currents-V05/actions/runs/48298391087) passed both Node and Chromium jobs.

- **Runtime:** Node `20.20.2` via `.nvmrc` and `actions/setup-node` `node-version-file`.
- **Browser automation:** Playwright `1.65.2`, with matching `playwright-core`, committed in `package.json` and `package-lock.json`.
- **Install:** CI uses `npm ci`; the previous ephemeral `npm init` and floating `npm install --no-save playwright` are removed.
- **Guard:** `tests/toolchain-contract.test.js` checks the manifest, lockfile, runtime pin, and workflow install commands.


## P2 priority manager save/reload smoke — in progress 2026-12-09

Branch `p2-manager-save-reload-smoke` adds a real-page Chromium round trip for Household, Culture, Religion, Location, Settlement, Education, Role, and Data Manager. It writes a controlled current-year change using the production storage API, reloads the manager page, and checks the value is restored with no uncaught page errors. CI is pending. This validates shared persistence/bootstrap wiring; it is not a substitute for testing each domain's create/edit/delete workflows. Character Manager remains deferred.


## P2 priority manager save/reload smoke — accepted 2026-12-09

PR #8 is merged into `main` as `2dad000977cc03bb5f54f3dcc1ab2434f47f6865`; CI run [48321948575](https://github.com/LadyBuu/Currents-V05/actions/runs/48321948575) passed 70/70 Node and 9/9 Chromium tests. Real-page save/reload round trips now cover Household, Culture, Religion, Location, Settlement, Education, Role, and Data Manager through the production storage module. This does not cover every domain-specific CRUD form or command. Character Manager remains deferred.


## P2 — Industry owner succession can report partial success and omit Household sale notification

- **Area:** Industry / cross-domain transactions
- **File:** `js/industry/industry-commands.js`, `IndustryCommands.resolveOwnerDeath`.
- **Status:** Fixed and merged via [PR #9](https://github.com/LadyBuu/Currents-V05/pull/9), merge `401f04041198b20d794712b6e5629555b1f7ed33`.
- **Confirmed defects:** Multi-enterprise update results were ignored; restore results were ignored; sale proceeds used a deferred Household mutation without an `afterCommit` publisher; and the Household rollback snapshot stored only wealth even though the update also changes metadata.
- **Change:** Validate transaction dependencies and each snapshot; abort on any rejected enterprise update; surface rejected restores as rollback failures; preserve coordinator error details; snapshot/restore the complete Household record; publish the Household wealth change via `commitTransactionUpdate` after commit; return post-commit notification errors.
- **Regression coverage:** `tests/industry-owner-succession-transaction.test.js` uses the production coordinator and IndustryCommands code to cover partial apply, failed rollback, post-commit notification timing, and complete Household restoration. CI run [48325332253](https://github.com/LadyBuu/Currents-V05/actions/runs/48325332253) passed 74/74 Node and 9/9 Chromium tests.
- **Next step:** Continue the remaining production transaction participant audit. The 16-call-site audit remains open.


## P2 — Education annual pipeline saves outside its transaction boundary

- **Area:** Education annual processing / cross-domain transactions
- **Files:** `js/education/education-annual.js`, `js/education/education-commands.js`.
- **Status:** Confirmed; implementation design and mutation-owner map required.
- **Defect:** Each eligible student's learning runs in an independent transaction and publishes notifications after that student commits. The global annual pipeline then performs optional graduation, settlement budget allocation, and school finance work before a single persistence call outside any transaction. If that save fails, prior in-memory mutations are not rolled back. The single-institution pipeline likewise leaves persistence to its caller.
- **Impact:** The command reports a persistence failure while in-memory annual changes remain. A reload can discard them; a later save can persist them despite the failed annual result.
- **Required next step:** Map the complete mutation scope for learning, graduation, budget allocation, and school finances, including Household/Industry side effects. Choose either one outer transaction with deferred student notifications or explicitly durable stage commits with accurate partial-completion results. Add final-save failure injection before implementation.


### Education annual pipeline follow-up: settlement budget sub-operation

- **Sub-issue:** `receiveSettlementBudget` ignored individual institution update failures and could partially allocate a settlement budget.
- **Status:** Fix and regression coverage are on branch `p2-education-budget-transaction`; final CI pending.
- **Change:** Full Education institution snapshot, checked per-institution writes, rollback on partial apply, notification discard on rollback, and post-commit notification flush.
- **Test:** `tests/education-settlement-budget-transaction.test.js` covers success, partial apply, rollback failure, and invalid totals.
- **Remaining:** The outer annual pipeline still has no encompassing transaction around learning, graduation, budgets, finances, and final persistence. The broader P2 item remains open.

### Education annual pipeline follow-up: settlement budget sub-operation — accepted

- **Status:** Fixed, merged, and CI-verified via PR #10, merge 37ef7065159a076e54ebe7e87e9f31ea5d3b2caa.
- **CI:** Workflow run 48329276875 passed 78/78 Node tests and the Chromium browser-storage regression.
- **Change/test:** Full Education institution snapshot, checked per-institution writes, rollback on partial apply, notification discard on rollback, and post-commit notification flush. Four regression tests cover success, partial failure, rollback failure, and invalid totals.
- **Remaining annual gap:** Still open. Mutation mapping identified RoleCommands, CharacterCommands, EducationHistory, SettlementCommands, HouseholdEconomy, EducationState, and saveMasterData as owners across learning, graduation, and finance.
- **New local consistency findings:** graduation's updateReputation ignores a failed institution write; public-school funding and private-school profit attempt compensating settlement/household transfers but do not inspect the compensation result. Address these with local transactions and injected-failure tests before designing the annual transaction boundary.

 
### Education graduation reputation/history consistency

- **Defect:** updateReputation ignored a rejected EducationState._updateInstitution result and still recorded reputation history.
- **Change:** The command now returns failure before writing history when the institution state update is rejected.
- **Regression coverage:** Tests cover failed and successful institution writes and verify history is written only after success.
- **Status:** Implemented on branch p2-education-reputation-write-check; CI pending.
- **Remaining:** Graduation still spans RoleCommands, CharacterCommands, EducationState, and EducationHistory without one encompassing transaction. Public/private finance compensation results also remain unchecked.


### School finance compensation reporting

- **Change:** Public funding and private profit now verify the reverse SettlementCommands/HouseholdEconomy transfer when the Education institution write fails.
- **Failure reporting:** A rejected or thrown compensation returns compensationSucceeded=false and exposes the compensation result/error; successful reversal is explicitly marked true.
- **Tests:** Injected failure tests cover settlement and household compensation success/rejection.
- **Status:** Implemented on p2-education-reputation-write-check; CI pending.
- **Remaining:** This detects and reports a partial cross-domain failure but does not prevent it. A true transaction still needs snapshots/restore support for settlement and household wealth plus Education state.


**Acceptance update:** Reputation/history write validation and public/private school-finance compensation checks are fixed and merged via PR #11 (`e704c16c40ad9a2916703782e5f28fd5b7e020b3`). CI run `48339201725` passed Node and Chromium browser-storage jobs. Graduation transaction boundary and full annual Education pipeline persistence remain open.


### Education graduation transaction boundary — owner/API gap

- **Confirmed:** graduation spans EducationState, CharacterState/CharacterCommands, RoleCommands and EducationHistory.
- **Character writes:** completion is one merge-write, but curriculum proficiency caps are separate merge-writes; each emits notifications immediately. CharacterState exposes no public transaction snapshot/restore API.
- **Role writes:** role assignment delegates to CharacterCommands and emits its notification immediately.
- **History/reputation:** graduateStudent ignores the return values from EducationHistory.recordStudentGraduated and updateReputation.
- **Decision:** do not wrap the existing calls in an Education-only or superficial coordinator transaction. First add a CharacterCommands batch operation and a defined deferred-notification boundary, then make history/reputation outcomes explicit and test rollback.
- **Status:** audited, not yet fixed. Annual Education transaction remains blocked on these owner contracts.


### Graduation side-effect reporting

- **Change:** graduateStudent now checks EducationHistory.recordStudentGraduated and updateReputation outcomes.
- **Result contract:** Returns historyRecorded, reputationUpdate and warnings. Graduation remains successful when these secondary effects fail, avoiding a false claim that committed core graduation was rolled back.
- **Tests:** Covers successful side effects and injected history/reputation failures.
- **Status:** Implemented on branch p2-education-graduation-outcome-reporting; CI pending.
- **Remaining:** Multi-domain graduation atomicity, Character batch writes, and deferred Character/Role notifications remain unresolved.

## Household follow-ups

- Household money now catches up year by year on the Household page. `processFullAnnualUpdate` in `annualProcessing.js` is still never called by anything.
