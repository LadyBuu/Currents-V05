# Overall systems audit

Audit date: 2026-11-27  
Repository: `LadyBuu/Currents-V05`  
Branch reviewed: `main`

## Scope and confidence

**Current audit status (2026-12-05):** This dated baseline is superseded where the repository action plan and refresh note below say otherwise. It is not a runtime certification. See [Repository Audit and Remediation Plan](repository-audit-action-plan.md).

This is a repository-wide **static architecture and risk audit**, not a claim that every function has been exhaustively tested. I enumerated the repository tree (498 entries), reviewed the canonical load order and core storage/integrity/transaction/maintenance modules, and inspected the diagnostics wipe/audit implementation plus the documented domain architecture and selected integration paths. The repository contains domain systems for characters/family, relationships, households/residences, locations, settlements/government, culture/religion, roles/ranks/apprenticeship/education/industry, crime/vendetta, disasters/events, names, selectors, and diagnostics.

No browser session, populated-world fixture, or automated test suite was run. Findings below distinguish directly observed behavior from risks requiring runtime confirmation. Existing domain documentation is substantial, but documentation is not proof of runtime correctness.

## Current refresh — 2026-12-29

The 2026-11-27 architecture baseline below is historical and is superseded by later implementation notes and the current [Repository Audit and Remediation Plan](repository-audit-action-plan.md). The latest whole-app source review is [Manual Configuration and Feature-Gap Audit](manual-configuration-audit-2026-12-29.md). It recorded two missing Settlement editors (government type and budget allocation); both were implemented on 2026-12-29 and are now documented in the manual-configuration audit and Settlement guide. Direct Settlement rank override was declined as unnecessary. Education modelling, annual processing, historical disaster and transaction issues remain separate work.

The active work list is maintained in [Maintenance Backlog](maintenance-backlog.md). Do not use the older dated findings below as an unqualified list of current defects.



### Settlement editor implementation — 2026-12-29

The two confirmed manual-configuration gaps identified by the 2026-12-29 source audit have been implemented:

- Settlement government type is selectable from Overview using the canonical government definitions and validated command.
- The four stored budget allocation targets are editable from Economy. The form supports partial non-negative amount updates, shows the known total and last configured year, and uses the fiscal command's persistence boundary.

Allocation targets remain separate from actual spending. The current annual Settlement processor applies debt interest only and does not automatically disburse these targets. This limitation is explicitly documented rather than hidden behind a misleading "annual budget" label.

See [Settlement Manager guide](settlement-manager-guide.md), [Settlement subsystem README](modules/settlement/README.md), and [Maintenance Backlog](maintenance-backlog.md). Node regression coverage is in `tests/settlement-budget-allocation-editor.test.js` and `tests/settlement-government-editor.test.js`. The populated-page budget allocation test passed in workflow [52601128515](https://github.com/LadyBuu/Currents-V05/actions/runs/52601128515); the full browser suite remains red on two unrelated Data Manager smoke tests tracked in the maintenance backlog.

## Executive summary

The project has a deliberate layered architecture and meaningful safeguards: canonical state modules, command boundaries, explicit persistence, integrity/repair separation, a cross-domain transaction coordinator, and domain documentation. The largest system-wide risk is **referential integrity during destructive operations**: the wipe tool explicitly retains dependent records for several scopes, while the general integrity system does not cover every domain edge. A second risk is **failure recovery consistency**: some operations snapshot and restore carefully, but the diagnostics year setter does not restore in-memory state when persistence fails.

## Findings

### P1 — Changing the world year can leave memory and storage disagreeing after save failure
**Location:** `js/diagnostics/data-wipe.js`, year setter.

The setter mutates `masterData.data.currentYear`, calls `markDataDirty()`, then `saveMasterData()`. If save returns false, it reports failure but leaves the changed year in memory. The UI therefore says the change failed while the live world may already be using the new year; a later save can persist it unexpectedly.

**Recommended fix:** snapshot the old year, restore it on failed save, invalidate relevant caches if year-dependent, and ensure the dirty state is handled consistently. Add a test for storage quota/write failure.

### P1 — Several wipe operations knowingly retain records that may point to deleted entities
**Location:** `js/diagnostics/data-wipe.js`, wipe configuration.

The current descriptions explicitly retain:
- location types and records referring to locations when places are wiped;
- place/location types when settlements are wiped;
- government type definitions when government records are wiped;
- role category definitions when roles are wiped;
- historical event, crime, and vendetta records when characters are wiped;
- character progress when schools are wiped;
- enterprise type definitions when industries are wiped.

Some retained references may be intentional history or reusable definitions. The current wipe configuration alone does not establish that each is safe, and the general integrity audit does not prove all such references are valid. In particular, character deletion retaining crime/vendetta history needs a declared policy for live IDs versus historical snapshots.

**Recommended fix:** define per-field reference policy (live foreign key, historical snapshot, reusable definition, or intentionally detached). For each wipe, either block on live dependents, clear/reassign them, or preserve them as explicitly historical. Add post-wipe integrity validation before save and report retained dependencies to the user.

### P1 — General integrity auditing has known domain coverage gaps
**Location:** `js/core/integrity.js` and domain state validators.

The core integrity module documents that family parent-child edge integrity and genealogy cycles are not audited there. The crime validator checks vendetta household references but omits some crime location/perpetrator/victim references and vendetta death participant references. Other domains may have their own validators, but there is no single demonstrated end-to-end cross-domain audit covering all canonical references.

**Recommended fix:** build a reference inventory per domain and have the diagnostics audit report coverage, including which reference classes are intentionally historical. Add family-edge dangling-parent and cycle checks in the family domain.

### P2 — Failed wipe rollback does not fully restore the pre-operation persistence state
**Location:** `js/diagnostics/data-wipe.js`, catch path.

Wipes snapshot configured fields (and additional household-related fields) and restore those fields on failure. After restoring, the catch path calls `markDataDirty()`; that schedules another save of the restored in-memory data, but the function does not verify that this restoration save becomes durable. The UI reports the wipe failed, but if the original save partially succeeded or the restore save also fails, storage and memory can diverge.

**Recommended fix:** use a storage-level transactional write/rollback contract or explicitly report “in-memory rollback completed; durable restoration could not be confirmed.” Test failed writes and reload afterward. The existing cross-domain transaction service is synchronous and only as strong as participant snapshots/rollback; it is not automatically a replacement for durable storage atomicity.

### P2 — The diagnostics “data audit” is a small completeness checklist, not a global integrity audit
**Location:** `js/diagnostics/data-audit.js`.

It currently checks five conditions: characters with no parents, location, birth year, or gender, and governments with no leader. It does not scan general dangling IDs, duplicate IDs, hierarchy cycles, household/residence consistency, role/rank assignments, education references, crime references, or cross-domain wipe consequences. Its status line counts characters and places, while government checks also run against places, which may be confusing to interpret as a comprehensive audit.

**Recommended fix:** label it as a completeness checklist or expand it into separate categorized validators with severity, affected record, reference target, and safe repair availability.

### P2 — Cross-tab storage coordination prevents some overwrites but does not guarantee conflict-free editing
**Location:** `js/core/storage.js` (documented contract).

The storage contract explicitly says cross-tab coordination does not silently overwrite dirty local changes, but also does not prevent a later overwrite. This is a known limitation, not a defect hidden by the code. Concurrent edits in two tabs can still require user-facing conflict handling or a reload/merge policy.

**Recommended fix:** surface a conflict state when remote data changes while local data is dirty; require explicit reload/keep-local resolution, or introduce versioned compare-and-swap semantics.

### P2 — Transaction atomicity is conditional, not universal
**Location:** `js/core/cross-domain-transaction.js`.

The coordinator is synchronous, rolls participants back in reverse order, and reports rollback failures. Its own contract correctly states that atomicity depends on each participant snapshotting canonical data, indexes, and caches, and that external side effects cannot be rolled back. Audit all callers to confirm they honor this contract and defer irreversible effects until after commit.

**Recommended fix:** add tests for partial apply failure, rollback failure, persistence failure, and after-commit exceptions for every transaction participant combination.

### P3 — Settlement crime reporting uses different geographic scopes for incidents and vendettas
**Location:** `js/tabs/settlement-crime-tab.js`.

Incidents are queried for the selected location only; vendettas are unioned across households in the settlement and sublocations. This is documented behavior, but the mixed scope can mislead users reading the tab as a settlement-wide report.

**Recommended fix:** label each scope in the UI or make both views consistently location-only or subtree-wide, as product intent dictates.


## Positive controls observed

- Storage has explicit load/save/import failure contracts and does not replace valid in-memory data on corrupt load.
- Save success is defined by an actual successful write; save wrappers can throw.
- The relationship domain is pulled into the canonical save blob at save time, with a corresponding reload path.
- Integrity finders are documented as pure; repair orchestration and persistence are separated.
- Maintenance distinguishes “scheduler ran” from “audit cycle succeeded,” and does not claim that marking dirty means durable save.
- Cross-domain transactions validate participants before mutation, include a participant in rollback before applying it, and report rollback failure rather than claiming false atomicity.
- Crime and settlement domains have explicit ownership boundaries and detailed documentation.

## Recommended order of work

1. Fix the year setter's failed-save rollback.
2. Define and implement wipe reference policies; run a post-wipe integrity check before saving.
3. Expand diagnostics beyond the five completeness checks, with domain-owned validators and explicit coverage.
4. Close integrity gaps in family edges and crime/vendetta references, preserving historical snapshots deliberately.
5. Add automated failure-path tests for storage, wipes, transactions, and cross-domain deletion.
6. Clarify settlement crime geographic scope and partial-result signaling.
7. Add a CI smoke check for script load order and missing required globals across each manager page.

## Coverage inventory

The repository tree includes the following system families, all included in the architecture inventory; not every function in every file was individually tested in this pass:

- Core/storage/schema/accessors/validation/integrity/maintenance/transactions
- Character identity, lifecycle, family, children, mortality, creation and deletion
- Relationships: friendship, romance, affairs, rivalry, jealousy, professional relationships and matchmaking
- Households, residences, assignment, staff, servants and household economy
- Locations, hierarchy and movement
- Settlements, government, law, economy, education, employment, features, prosperity, religion, crime and roles
- Government and government assignments/economy/laws
- Culture and culture generation/validation
- Religion, laws, inheritance and places of worship
- Roles, ranks and apprenticeship/professional knowledge
- Education, learning, history, annual processing and institution records
- Industry, enterprise types, economics, migration and annual processing
- Crime, vendettas and law integration
- Disasters and events/timeline/census/annual processing
- Names, selectors, matchmaker, UI managers and diagnostics

A true exhaustive audit requires executable tests with representative populated data and failure injection. This report is the static review baseline, not a certification that every listed system is defect-free.


## Follow-up transaction audit

The cross-domain transaction caller audit, including all 16 production call sites, the post-commit notification fixes, and remaining runtime-test limitations, is documented in [Cross-domain transaction audit](cross-domain-transaction-audit.md).

## Follow-up CSS and visual consistency audit

The presentation-layer review, including theme loading, duplicated manager shell rules, JavaScript-owned styling, generated class names, and the recommended standardisation sequence, is documented in [CSS and visual consistency audit](css-styling-audit.md).


## Re-audit comparison — 2026-11-27

Compared this baseline with the current source and the focused settlement/crime audit. The previously listed settlement crime-law null-data hazard is **fixed at source level**: `CrimeLawIntegration` treats a valid location without a settlement as having no settlement-level civil laws, while malformed law data for an existing settlement fails explicitly. Regression cases are present in `tests/crime-settlement-law.test.js`; execution remains unverified. The obsolete finding has been removed from the open findings and work order.

The validation source also now accepts lowercase hyphens in variable keys (`VARIABLE_KEY_REGEX: /^[a-z0-9_-]+$/`), resolving the reported `k-*` key rejection. This was checked against source; no runtime validation was performed.

No other prior open finding was removed: the current inspection did not establish that the remaining data-wipe, integrity-coverage, storage-conflict, transaction-test, or settlement-reporting items are fixed. The CSS audit and maintenance backlog remain source-review baselines; their reported items were not individually revalidated in this pass. This was a targeted re-audit, not a fresh exhaustive scan of every module.


## Verification update — 2026-11-28

Reviewed the current default-branch source for `js/core/integrity.js`, `js/diagnostics/data-wipe.js`, and `js/core/cross-domain-transaction.js`, plus `tests/cross-domain-transaction.test.js`. This was source verification only; no local runtime or populated-world tests were executed.

- **Crime/vendetta references — superseded:** the current read-only Diagnostics report does not scan crime/vendetta actor IDs. The 2026-11-28 claim that these fields were repaired through `repairAllData()` does not match the current `integrity.js` source: no public repair aggregator exists. Crime/vendetta actor IDs are preserved as historical provenance by the wipe policy, so their live-versus-snapshot semantics must be resolved before classifying them as dangling live references.
- **Family edges:** dangling parent/child references and genealogy cycles are included in the current read-only report. Legacy immediate-mutation repair code is not exposed to Diagnostics; safe family repair remains a separate preview/transaction requirement.
- **Wipe policy:** current configuration confirms that several wipes intentionally retain dependent/live records (notably locations, settlements, schools, and historical crime/vendetta records). The retained-field policy labels these as review/policy items rather than proving referential safety. The broad schema-pattern cleanup from prior commits was not exhaustively validated against every field schema here; keep this finding open pending a field-by-field inventory and representative fixtures.
- **Transactions:** source and existing tests cover reverse-order rollback, rollback failure reporting, failed-save compensation, and post-commit notification errors. Test execution remains unverified, and the tests exercise the coordinator with synthetic participants rather than every production participant combination.
- **Year setter and wipe persistence:** not independently revalidated in this pass; prior findings remain open.

The source inspection also confirms that the older audit narrative is a baseline, not a current status ledger. Findings above should be read alongside the dated follow-up sections; no claim of exhaustive system verification is made.


## Repository audit refresh — 2026-12-05

The current `main` source was rechecked for the highest-risk findings. This is a targeted static refresh, not a rerun of the full 2026-11-27 audit and not a browser/runtime test.

### P1 historical finding — General data-wipe rollback boundary (remediated in Phase 1)

**Location:** `js/diagnostics/data-wipe.js`.

At the time of this audit refresh, the wipe restored only configured target collections while the broad reference traversal could mutate other collections. That finding has since been remediated: the wipe snapshots the complete canonical data object, restores closure-backed state, validates recognised references, and skips compensating persistence after incomplete rollback. The current policy and regression evidence are in [Data Wipe Reference Policy](data-wipe-reference-policy.md).

**Verification still required:** a full application session against a populated-world fixture, including reload verification. The isolated Chromium/localStorage failure-injection harness has since passed. Do not execute wipes against a user's only world as a test.

### Corrected documentation — Family-edge integrity is now implemented

The 2026-11-28 note saying family edges were read-only and could not be repaired is stale. Current `js/core/integrity.js` contains `findBrokenFamilyEdges()` and `repairBrokenFamilyEdges()`, and delegates removal through `FamilyCommands.removeEdgesById()` in `js/character/family-commands.js`. The finder checks missing parent/child character references and genealogy cycles; repair removes the affected edge IDs through the family command boundary. This is source-level confirmation only. Automated test execution and populated-world verification remain outstanding.

### Confirmed P2 — Diagnostics completeness checklist remains deliberately narrow

`js/diagnostics/data-audit.js` currently labels itself a completeness checklist and checks five conditions: characters without parents, location, birth year, or gender, and locations/governments without a leader. It explicitly tells users that it is not a global integrity audit. Broader validators exist in `js/core/integrity.js`; the remaining task is to present their coverage and results coherently rather than imply that the five-item checklist is comprehensive.

### Transaction verification boundary

The cross-domain transaction coordinator has a separate focused audit in [Cross-domain transaction audit](cross-domain-transaction-audit.md). Its synthetic participant tests now execute in GitHub Actions; production participant combinations and browser storage failure injection remain unverified. The Diagnostics wipe uses its own full-world snapshot/rollback flow.

### Evidence and unresolved work

- Source inspected: `js/diagnostics/data-wipe.js`, `js/diagnostics/data-audit.js`, `js/core/integrity.js`, `js/character/family-commands.js`.
- No automated tests were executed during the original static refresh; subsequent GitHub Actions verification is recorded below.
- No browser session, populated-world fixture, storage-failure injection, or reload verification was run.
- The 2026-11-27 CSS and maintenance findings remain dated baselines until each is revalidated against current source and reproduced where appropriate.
- Follow the phase order and acceptance criteria in [repository-audit-action-plan.md](repository-audit-action-plan.md).


### P1 implementation update — 2026-12-05

The first remediation for the wipe rollback defect is now committed in `js/diagnostics/data-wipe.js`.

- The operation snapshots the complete canonical `masterData.data` object before mutation and restores the root object in place on failure.
- RelationshipState and FamilyState are snapshotted/restored when present; character wipes clear both closure-backed states.
- A compensating save is skipped if any in-memory restoration step fails, preventing a partial rollback from being written.
- When memory restoration succeeds, durable restoration is attempted and the result is reported separately.
- Post-wipe validation checks for remaining references recognised by the current typed-key policy. Singular/plural array-field coverage now exists for all twelve wipe scopes; this caught and fixed previously missed fields such as `locationIds`.
- Historical containers (history, timelines, events, crimes, vendettas, incidents, disasters, snapshots) are excluded from live-reference clearing so provenance IDs remain intact.
- The reference classifier covers nested household `members` arrays and object entries, government-type `allowedRankIds`, and deliberately leaves reusable educational subject definitions/progress links intact during school wipes.
- The Diagnostics current-year setter now restores and attempts to persist the previous year after a failed save.

**Verification:** GitHub Actions run [47570969718](https://github.com/LadyBuu/Currents-V05/actions/runs/47570969718) passed 31 Node regression tests and 2 Chromium browser tests. The browser suite exercised the actual Diagnostics page and storage.js against a representative populated fixture, verified persistence after reload, and injected QuotaExceededError to confirm rollback and preservation of the prior stored world.

**Phase 1 implementation and acceptance are complete.** The source-backed persisted fields found in this review have explicit policy and representative fixtures. The classifier remains name/shape-based and must be updated when new persisted ID fields are introduced. The actual Diagnostics page and storage.js passed Chromium tests against a representative populated-world fixture, including reload verification and injected localStorage failure. See [Data Wipe Reference Policy](data-wipe-reference-policy.md).


## P1 remediation update — 2026-12-05

The Diagnostics wipe rollback boundary and the shared transaction coordinator have been remediated. The wipe now snapshots the complete canonical world, restores available closure-backed state, validates recognised references, and avoids compensation after incomplete in-memory rollback. The coordinator follows the same no-partial-compensation rule.

The follow-up schema review also corrected live reference gaps involving settlementData, nameLists, character education maps and rosters, household enterprise/member arrays, structured character professions, taughtRoles, and enterprise character ownership/workers. Character-owned private schools now block character wipes pending reassignment. The current implementation is covered by GitHub Actions run [47570969718](https://github.com/LadyBuu/Currents-V05/actions/runs/47570969718): 31 Node regression tests and 2 Chromium browser-storage tests passed, with 0 failures.

The Diagnostics wipe workflow has passed representative populated-world browser verification. This does not claim that every production domain participant or every future persisted field has been exhaustively exercised.


## Browser storage verification update — 2026-12-05

The browser suite covers both the isolated wipe script and the actual Diagnostics page with storage.js. It verifies successful persistence after reload and injects a QuotaExceededError to confirm canonical rollback and preservation of the previous stored payload. GitHub Actions run [47570969718](https://github.com/LadyBuu/Currents-V05/actions/runs/47570969718) passed 31 Node tests and 2 browser tests.

The test uses a representative fixture, not a user's world, and does not claim that every production manager has been exhaustively exercised.


## Phase 1 acceptance — passed

GitHub Actions run [47570969718](https://github.com/LadyBuu/Currents-V05/actions/runs/47570969718) passed 31 Node regression tests and 2 Chromium browser tests. The browser suite exercised the actual Diagnostics page and storage.js with a representative populated fixture. It verified successful wipe persistence after reload and injected localStorage quota failure, confirming rollback of in-memory data and preservation of the previously stored world. This closes the Phase 1 Diagnostics wipe acceptance criteria; broader coverage of every production manager remains ongoing system maintenance.


## Phase 2 refresh — 2026-12-05

The original `js/core/integrity.js` was not a functioning unified audit despite its header: it ended after `repairBrokenFamilyEdges()`, had no closing IIFE, and exported no public report API. Diagnostics was loading only the small completeness checklist.

The module is now syntactically complete and exposes a pure `window.DataIntegrity.audit()` report. Diagnostics loads accessors and the integrity module, then renders integrity findings separately from completeness prompts. Initial coverage includes duplicate/missing IDs, place hierarchy and cycles, current character locations, canonical relationship participants, household member/department-head references, rank and role assignments, apprenticeships, and family edges. Contradictory apprenticeship links are warnings. Validator failures are surfaced rather than silently treated as clean data.

No repair action is exposed. Existing repair functions mutate immediately and do not yet meet the preview/transaction contract required for safe user-facing repair.

**Superseded Phase 2 status:** the first report did not cover Government leader/location links, residences, settlement ownership, culture/religion associations, Education rosters/progress, or Industry ownership/workers. The later Phase 2 refresh below records the validators added since that baseline.


### Phase 2 implementation update — 2026-12-05

The unified report now covers the first broad set of active domain references: Government departments, positions, required assignment fields, date ranges, active duplicate appointments, role/skill snapshots, active place leaders, leader pointer reciprocity and allowed ranks; character/culture/place/religion associations; religious leaders and worship-place clergy; household membership/positions/assignments, residence occupancy and reciprocal enterprise ownership; Education active rosters/headmasters/owners/taught roles, student attendance/enrolment, character-side subject progress and reciprocal enrolment; Industry owners, workers, types and locations; family parent/child, pregnancy, surrogacy and adoption links; and location-keyed Settlement government/justice/religion/feature/rank/specialization, watch, theocracy policy, fiscal/budget, civil-law, historical disaster/crime impact and demolition records. Crime/Vendetta lifecycle invariants distinguish unresolved household dependencies from historical actor snapshots. Disaster structural-damage records and EventLog shape are validated without treating historical subjects or locations as live foreign keys. Settlement validation tests execute the actual domain definitions and rules. Additional canonical collections and nested Government IDs are included in duplicate detection.

The maintenance scheduler was also corrected. Its former contract required `repairAllData()`, which was absent, and would have applied repairs without a preview. It now records read-only reports, treats failed validators as a failed audit cycle, and never mutates canonical world data.

GitHub Actions run [47585793141](https://github.com/LadyBuu/Currents-V05/actions/runs/47585793141) passed 60 Node tests and 3 Chromium tests. The browser suite verified that Diagnostics loads the Settlement and Crime dependencies, executes valid Settlement, Crime, Disaster and EventLog fixtures, and renders the unified report, including explicit owning-domain metadata, without changing the underlying world.

**Phase 2 broad implementation is complete, with explicit verification limits:** 60 Node tests and 3 Chromium browser tests pass. Remaining work is legacy/imported-world fixtures and a product decision on whether EventLog's 5,000-entry retention cap is sufficient for long-term archival. EventLog subjects are untyped ID/name snapshots, not live references. Crime actor/location IDs and resolved Vendetta participant/household/death IDs are historical provenance; unresolved Vendetta household links remain live dependencies, and Household wipe blocks rather than orphaning them. Disaster records do not contain a canonical victim list; death actor IDs are held in character death history and EventLog subjects. Government role/skill-at-appointment fields are validated as historical snapshots; eligibility is not recalculated against later-edited position requirements. Automatic repair remains intentionally unavailable.

## Verification update — 2026-12-09

The P1 FamilyCommands and cross-tab persistence corrections are merged and verified; Government Manager startup, Events Manager facet clarity, priority-manager tab activation, and the reproducible regression toolchain are also merged with passing Node/Chromium CI. PR #7 pins Node `20.20.2` and Playwright `1.65.2`, commits the npm lockfile, and replaces floating dependency installation with `npm ci` (merge `52f642ce66b983163a8c7debf90e02f763d433d2`; CI run [48298391087](https://github.com/LadyBuu/Currents-V05/actions/runs/48298391087)).

PR #8 completed the next browser verification pass and merged as `2dad000977cc03bb5f54f3dcc1ab2434f47f6865`. CI run [48321948575](https://github.com/LadyBuu/Currents-V05/actions/runs/48321948575) passed 70/70 Node tests and 9/9 Chromium tests. The suite verifies real storage save/reload round trips through the page script stacks for Household, Culture, Religion, Location, Settlement, Education, Role, and Data Manager. This is shared persistence/bootstrap coverage, not proof that every domain-specific form or command has been tested. Domain-specific CRUD persistence and Character Manager's deferred audit remain open.


## Cross-domain transaction follow-up — 2026-12-09

The existing 16-call-site transaction inventory is being revalidated against current production code, not treated as proof of atomicity. The first confirmed defect was in Industry owner succession: ignored update/restore results could hide partial mutation, and deferred Household sale proceeds had no post-commit publisher. PR #9 merged the fix as `401f04041198b20d794712b6e5629555b1f7ed33`; CI run [48325332253](https://github.com/LadyBuu/Currents-V05/actions/runs/48325332253) passed 74 Node and 9 Chromium tests. Remaining production participants still require review.


## Education annual persistence boundary — 2026-12-09

A further P2 transaction gap is confirmed. Per-student learning transactions commit and flush notifications before the global annual pipeline's single save. Graduations, settlement budget allocation, and school finances also occur before that save. If persistence fails, the pipeline reports failure but does not restore those in-memory mutations. The single-institution entry point similarly delegates persistence to its caller. The full mutation-owner map and failure-injection design are tracked in [Cross-domain Transaction Audit](cross-domain-transaction-audit.md) and [Maintenance Backlog](maintenance-backlog.md). No production code change is included yet; a partial rollback of only Character/Education state would be unsafe.


## Current repository status — 2026-12-28

The current main head is `52aedca66c93ca881a9cdb81cf37f7bb8032fc8c`. Since the earlier audit snapshots, the repository has added consolidated household net-worth reporting, recurring financial transfers, dated employment history, management UI for those records, and a culture-keyed Name subsystem guide. See [Economy Module](modules/economy/README.md), [Household Module](modules/households/README.md), [Character Economy](modules/character/economy-README.md), and [Name Module](modules/names/README.md).

The latest CI run (52382285855) passed the deployment job and Chromium storage regression. The Node suite passed 238/240 tests. Both failures were test harness defects:
- The Rank Manager persistence test matched a deprecated API name in a comment, not executable code. Rank Manager calls `RankCommands.persist()`.
- The schema migration harness stubbed `normalizeMasterData()` as an identity function and therefore failed to supply a default array that the production schema normalizer correctly creates.

PR #124 corrects both tests and uses the real production schema normalizer in the migration harness. GitHub Actions run [52384986722](https://github.com/LadyBuu/Currents-V05/actions/runs/52384986722) passed **241/241 Node tests and 49/49 Chromium tests**. The browser suite includes the new Character Manager employment and recurring-payment workflows, verifies reload persistence, and confirms that creating a recurring schedule does not execute a transfer. The new Node office-release page contract also checks all 13 lifecycle-enabled standalone pages. The main branch's earlier red run is resolved by this follow-up once merged; PR #124 remains open at the time of this report.

The generated `reference/repository-structure.txt` is refreshed from the current branch tree. `reference/load-order.txt` now records the economy UI dependency chains for Character Manager and Household Manager. This source-order inventory does not substitute for manual browser interaction with every new form.

Remaining high-value work is unchanged in principle: finish the cross-domain transaction participant audit; expand legacy/imported-world integrity fixtures; decide EventLog retention/archival semantics; reconcile shared manager-shell CSS; and complete the Character Manager modal/family/children/Culture/Matchmaker audit. No automatic repair or historical data seeding was performed during this pass.


## CI verification update — 2026-12-29

GitHub Actions run [52605805119](https://github.com/LadyBuu/Currents-V05/actions/runs/52605805119) passed both jobs on commit `3092872872d9dd2b9294d4b40ec879069d370059`: Node regression tests and the complete Chromium browser-storage suite. The earlier Data Manager smoke failures recorded under CI-01 did not reproduce. No timeout increase or production workaround was used. The CI-01 blocker has been removed from the active backlog; broader Character Manager workflow verification and domain-specific CRUD coverage remain separate open work.


## Character-picker consistency update — 2026-12-29

A consistency pass now uses shared `CharacterPickerKit` identity markers in Matchmaker Romance and household/residence staff candidate rows. Residence owner character selection and rank/role assignment already route through the shared character selector. Domain-specific filters and staff eligibility indicators remain owned by their respective workflows rather than being flattened into a generic selector. Regression coverage was added; full Node and Chromium verification is running in workflow [52607439614](https://github.com/LadyBuu/Currents-V05/actions/runs/52607439614).


## Shared manager-shell CSS reconciliation — 2026-12-29

UI-01 is complete. `manager-shell.css` is the canonical owner of the modern topbar, toolbar button, responsive tab-rail, two-row header, shared workspace base layout, mobile drawer positioning/open state and backdrop structure for standard `.app-layout` managers, the Government/Settlement/Location location-tree drawer, the Family Tree character drawer and the generic sidebar template. It also owns reduced-motion handling and synchronises each burger button's `aria-controls`/`aria-expanded` state with the drawer. Character, Culture, Education, Household, Religion and Role no longer carry duplicate mobile drawer positioning/open-state rules. Local stylesheets retain workspace direction, backdrop shade variables, safe-area refinements and content-specific responsive rules. Data Manager's local topbar/tab baselines have been removed. `common.css` remains a compatibility layer for pages that do not load the manager shell. Node and Chromium regression suites passed in [GitHub Actions run 52617500976](https://github.com/LadyBuu/Currents-V05/actions/runs/52617500976), including drawer behaviour at 360px and 768px and desktop layout restoration at 1024px. Full screenshot comparisons across every named theme remain part of the broader CSS visual audit. See [Repository Audit and Remediation Plan](repository-audit-action-plan.md) and [Maintenance Backlog](maintenance-backlog.md).


The shared workspace layout CSS pass has moved common `.app-layout`, `.sidebar`, `.sidebar-header`, `.sidebar-list`, `.main-panel`, `.tab-content-wrapper` and `.tab-pane` base rules into `manager-shell.css`, removing duplicate base blocks from Character, Culture, Education, Role, Household and Religion Manager. A subsequent pass centralised the mobile off-canvas positioning and open-state transform for the shared `#locationsSidebar` used by Government, Settlement and Location Manager. Their page-specific workspace direction, overlay and content rules remain local. The earlier Data Manager topbar/tab cleanup and the broad layout move passed the recorded regression workflow; the latest location-drawer ownership pass is awaiting its own CI result. The location-tree sidebars remain structurally distinct from the generic `.sidebar` abstraction.
