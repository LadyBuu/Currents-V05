# Currents-V05 — Repository Audit and Remediation Plan

**Status (reconciled 2026-12-29):** Phase 1 complete; Phase 2 broad implementation complete with legacy/imported-world and EventLog limits. The whole-app manual configuration audit is recorded in [Manual Configuration and Feature-Gap Audit](manual-configuration-audit-2026-12-29.md), and the [Maintenance Backlog](maintenance-backlog.md) now contains active work only. The 2026-12-29 manual-configuration audit's two confirmed Settlement editor gaps (government type and budget allocation) have since been implemented. Direct Settlement rank override was declined as unnecessary and is not backlog work. The latest workflow on 2026-12-29 passed Node tests but failed the browser-storage job (run [52594949859](https://github.com/LadyBuu/Currents-V05/actions/runs/52594949859)); deployment passed (run [52594948691](https://github.com/LadyBuu/Currents-V05/actions/runs/52594948691)). Phase 3–6 remain ongoing. P1 FamilyCommands and cross-tab persistence fixes are merged via [PR #3](https://github.com/LadyBuu/Currents-V05/pull/3). Government bootstrap via [PR #4](https://github.com/LadyBuu/Currents-V05/pull/4); Events facets via [PR #5](https://github.com/LadyBuu/Currents-V05/pull/5); priority manager smoke coverage via [PR #6](https://github.com/LadyBuu/Currents-V05/pull/6); pinned regression tooling via [PR #7](https://github.com/LadyBuu/Currents-V05/pull/7); priority-manager save/reload and transaction work via PRs #8/#9; consolidated wealth/transfers/employment via PRs #120/#121; and economy management UI plus Name module documentation via [PR #123](https://github.com/LadyBuu/Currents-V05/pull/123). The 2026-12-28 main workflow passed deployment and browser-storage tests but failed two Node assertions caused by a comment-sensitive source assertion and a migration harness that stubbed the production normalizer; PR #124 corrects both and passed GitHub Actions run [52384986722](https://github.com/LadyBuu/Currents-V05/actions/runs/52384986722): 241/241 Node tests and 49/49 Chromium tests. Unified integrity report is browser-verified; legacy/imported-world coverage, EventLog archival policy, full transaction participant coverage, shared-shell CSS reconciliation, and deeper Character Manager workflow verification remain open.  
**Current-status clarification (2027-01-02):** The long status paragraph immediately below is a dated 2026-12-29 audit baseline, not a live repository status. Gate A, Gate B and Gate C are now closed within their defined scopes; the current active work and ownership boundaries are maintained in [the maintenance backlog](maintenance-backlog.md). Character historical consumer closeouts #375–#378 are merged. PR #380 also hardened missing-world recovery so an absent IndexedDB record cannot silently initialise an empty world; its exact-head Node and Chromium checks passed. The IndexedDB migration core is implemented; its actual architecture, recovery boundaries and remaining cleanup are recorded in [the IndexedDB implementation record](indexeddb-migration-plan.md). Do not use the historical workflow result or phase labels in the paragraph below as current CI or completion evidence.

**Prepared:** 2026-12-05  
**Baseline reviewed:** `main`, commit `6f5f1dde9354153f2dde2f3ef063715da477117d`  
**Scope:** Repository-wide correctness, data integrity, integration, runtime behaviour, maintainability, UI consistency, tests, and documentation.

## Whole-app manual configuration audit — 2026-12-29

A source-level review compared the major manager pages, tab renderers, modal modules, domain command exports and subsystem documentation. The audit initially confirmed missing Settlement government-type and budget-allocation editors. Both have since been implemented and documented. Direct Settlement rank override was explicitly declined; the normal eligibility-based Upgrade action remains the intended user workflow. Civil laws, state religion, religious-law policy, tax rates, justice severity and watch settings do have UI controls; the earlier Settlement-only checklist overstated those gaps. See [Manual Configuration and Feature-Gap Audit](manual-configuration-audit-2026-12-29.md) for the domain matrix, evidence and limitations. The [Maintenance Backlog](maintenance-backlog.md) has been rewritten to contain only active, unresolved or decision-required work.

This is a static source audit, not a full browser CRUD certification. The settlement government-type and budget-allocation editors have dedicated Node regression coverage; check the current workflow results before treating the full page workflows as browser-verified.

## Documentation baseline update — 2026-12-05

The documentation reconciliation pass has been completed before implementation. The project-wide audit reports, maintenance backlog, semantic rules, focused transaction/settlement/CSS audits, subsystem reference files, script load-order inventory, and generated repository structure now point back to this plan or record their current evidence limits. See [Documentation Index](README.md) for the full map. This update changes documentation only; no application behaviour has been changed and no tests or browser verification have been run.

## P1 reliability acceptance — 2026-12-09

PR #3 was merged into `main` as `894d512e9bb8bec90d28565465f8f31222fce695`. GitHub Actions run [48291334013](https://github.com/LadyBuu/Currents-V05/actions/runs/48291334013) passed both Node and Chromium jobs on the final PR head. The Node suite passed 63/63 tests, and the Chromium browser-storage suite, including the real two-tab stale-write regression, passed. The optimistic compare-before-write guard remains explicitly limited by localStorage's lack of atomic compare-and-swap.

## P2 Government Manager bootstrap remediation — 2026-12-09

The next Phase 3 lifecycle item is the Government Manager's duplicated storage initialisation. The page now captures the early `initializeStorage()` result before domain modules load; the page bootstrap reuses that result, refuses to continue when storage hydration failed, and no longer performs a second `loadMasterData()` call. Regression coverage includes a Node load-order/contract test and real-page Chromium tests for successful tab routing and corrupt-world startup. PR #4 was merged into `main` as `4ec86984cf2a3074c147943bebeccd5f57f0445e`. GitHub Actions run [48294353020](https://github.com/LadyBuu/Currents-V05/actions/runs/48294353020) passed both jobs: 64/64 Node tests and 6/6 Chromium browser tests. The Government Manager bootstrap correction is accepted.

## Repository audit refresh — 2026-12-28

The current `main` head is `52aedca66c93ca881a9cdb81cf37f7bb8032fc8c`. PR #123 is merged. Its economy management UI is loaded after the recurring-payment service on Character Manager and Household Manager; the source-derived dependency chain is recorded in [reference/load-order.txt](reference/load-order.txt). The Name module's current culture-keyed model is documented in `modules/names/README.md`; the former country-keyed text file is explicitly legacy.

The latest main CI run (52382285855) completed with 238/240 Node tests passing and the browser-storage job passing. The two failures were defects in test assertions/harnesses, not observed production failures:
- `ranks-selector-contract.test.js` matched the words `saveMasterData()` in a block comment even though the executable Rank Manager code uses `RankCommands.persist()`.
- `storage-schema-migrations.test.js` replaced the production `normalizeMasterData()` with an identity stub, then expected the normalizer to supply the default `placesOfWorship: []` collection. The test now loads the actual `storage-schema.js` before `storage.js`.

The remediation branch adds these corrections and regenerates `reference/repository-structure.txt` from the current tracked tree. CI must pass before these test repairs are accepted. The PR also adds browser tests for employment creation and recurring-schedule creation, including reload persistence and proof that schedule creation does not execute a transfer.

Character Manager is no longer wholly untouched: a first pass and focused Chromium tests now cover stale character visibility, identity selection, filtered family selection, selected family-rule behaviour, and office release on death/deletion. The full audit remains incomplete: every modal submit, broader family/children flows, Culture and Matchmaker entry points, and other pages that load lifecycle/deletion commands still need review.



## Settlement manual-editor remediation — 2026-12-29

Both confirmed Settlement manual-configuration gaps from the whole-app audit are now addressed:

- Government type: Overview selector backed by `SettlementGovernmentDefinitions` and `SettlementGovernmentCommands.setGovernmentType()`.
- Budget allocation: Economy section and modal backed by `SettlementQueries.getBudgetAllocation()` and `SettlementFiscalCommands.setBudgetAllocation()`.

The allocation editor preserves the domain contract: partial updates, finite non-negative amounts, and current-year stamping only when a value changes. It does not impose a percentage total or treasury cap that the rules do not define. Allocation targets remain distinct from actual spending; the current annual Settlement processor does not automatically disburse them.

Regression tests were added in `tests/settlement-government-editor.test.js` and `tests/settlement-budget-allocation-editor.test.js`. A populated-page Playwright test now exercises allocation editing, save/reload persistence, and separation from actual spending in `tests/browser/settlement-manager.test.js`; it passed in workflow [52601128515](https://github.com/LadyBuu/Currents-V05/actions/runs/52601128515). The complete Chromium suite remains red on two separate Data Manager smoke tests, tracked as CI-01 in the maintenance backlog.

## Purpose

This plan turns the repository audit into a controlled sequence of work. The priority is to protect saved worlds and prevent cross-domain corruption before attempting broad refactoring or cosmetic improvements. Changes should be small enough to verify, with regression coverage added alongside each fix.

This is an audit/remediation plan, not a claim that the application has passed runtime verification. Static source inspection cannot establish that every manager works in a browser with populated data.

## Working rules

1. **Protect user data first.** No destructive repair, migration, wipe, or bulk normalisation is to be run against real user data as an audit shortcut.
2. **Preserve established behaviour.** Do not redesign domain rules or remove functionality merely to simplify implementation. Confirm intended semantics before changing ambiguous behaviour.
3. **Use domain ownership.** A domain owns its canonical state and commands; cross-domain operations must use explicit contracts and coordinated transactions.
4. **Make rollback real.** A failed operation must restore all affected in-memory state and must not falsely claim durable recovery when storage cannot confirm it.
5. **Test failure paths.** Include persistence failures, partial mutation, rollback failures, stale references, duplicate IDs, and reload behaviour, not just happy-path examples.
6. **Verify before closing findings.** Distinguish source-level fixes, automated-test results, and browser/runtime confirmation. A file existing or a tab being registered is not proof that the feature works.
7. **Keep documentation current.** Every completed phase updates the relevant domain contract, audit status, maintenance backlog, test instructions, and load-order/path inventories where applicable.
8. **Keep scope controlled.** Character Manager receives its own deeper audit later; this plan does not silently expand that deferred work into the first phases.

## Priority and phases

### Phase 1 — Data safety and destructive-operation correctness (P1)

**Goal:** Make wipes, year changes, and other destructive or multi-collection operations safe under failure.

**Implementation update — 2026-12-05:** The first rollback correction is committed. Wipes now snapshot the full canonical data object, restore it in place, snapshot/restore RelationshipState and FamilyState when present, avoid compensation writes after incomplete memory restoration, validate recognised remaining references, and preserve IDs inside historical containers. The year setter now attempts and reports a durable compensating save after failure. Regression fixtures exercise singular/plural scalar and array reference fields for all twelve wipe scopes; that matrix caught and corrected a pluralisation defect in the old array classifiers. Additional schema-grounded cases cover nested household member arrays, object-shaped member entries, government-type `allowedRankIds`, and the deliberate preservation of reusable educational subject references during school wipes. Historical disaster records are also preserved. Regression tests were added and a direct JavaScript runtime harness passed six scenarios. This was the initial implementation status. It has been superseded by the expanded schema-backed cleanup, 31 passing Node tests, and a passing Chromium/localStorage failure-injection test recorded in the later Phase 1 updates. The later Diagnostics-page browser test also passed against a representative populated-world fixture; see the latest Phase 1 acceptance section and [Data Wipe Reference Policy](data-wipe-reference-policy.md).

Work:
- Re-audit `js/diagnostics/data-wipe.js` from entry point through reference cleanup, snapshots, persistence, rollback, and UI reporting.
- Build a field-by-field reference inventory for every wipe scope. Classify each reference as a live foreign key, historical snapshot, reusable definition, or intentionally detached value.
- Ensure rollback covers every collection mutated by cleanup, not only the collections selected for deletion and special-case household fields.
- Avoid compensating saves that can persist a partially restored state. Define what can and cannot be guaranteed when the storage layer itself fails.
- Validate the complete post-wipe world before persistence; report retained dependencies and blocked/cleared references.
- Recheck the current-year setter and every similar mutate-then-save path. Restore memory and dirty/cache state if persistence fails.

Acceptance:
- Tests prove successful wipes preserve the declared historical/reusable records and remove or resolve all live references according to policy.
- Injected save failure leaves memory unchanged; a subsequent reload yields the pre-operation state where durable rollback is supported.
- Failed rollback or failed durable restoration is reported honestly and does not claim success.
- No repair is run against real user data without a separately defined backup and recovery procedure.

### Phase 2 — Unified integrity diagnostics (P1/P2)

**Goal:** Give users and maintainers a reliable account of world integrity across domains.

**Implementation update — 2026-12-05:** The original `js/core/integrity.js` was found to be an unfinished file: it ended after family-edge repair, had no closing IIFE, and exposed no public audit API. It is now syntactically complete and exposes a read-only `window.DataIntegrity.audit()` report. The Diagnostics page loads the required accessors and integrity module and displays the report alongside the separate completeness checklist. Initial checks cover duplicate/missing IDs, place hierarchy and cycles, current character locations, canonical relationship participants, household member/department-head references, rank/role assignments, apprenticeships, and family edges. Contradictory apprenticeship links are warnings. Validator exceptions are surfaced as failed checks. Existing immediate-mutation repair functions are deliberately not exposed to the UI; there is no automatic repair button.

Regression tests cover clean worlds, malformed/duplicate IDs, dangling references, cycles, historical-provenance exclusions, contradiction severity, report purity, and the expanded Government, Culture, Religion, Residence, Education, Industry, Settlement, Crime/Vendetta, Disaster and EventLog contracts. Education checks character-side subject progress and reciprocal active enrolment records. Government checks required assignment fields, date ranges, active duplicate appointments, role/skill snapshots, place leader terms, rank eligibility and leader-pointer reciprocity. Settlement checks canonical government/justice/watch/fiscal/budget/law/feature policies plus historical disaster/crime impacts and demolition records. Crime/Vendetta checks lifecycle invariants while distinguishing unresolved household dependencies from historical actor snapshots. Disaster and EventLog records receive structural checks without treating historical subjects or locations as live foreign keys. Household wipe now blocks when an unresolved Vendetta depends on a household being deleted. Settlement tests execute the actual pure definition/rule modules rather than test doubles. Maintenance scheduler tests confirm that audits are read-only and failed validators do not advance the schedule. GitHub Actions run [47585793141](https://github.com/LadyBuu/Currents-V05/actions/runs/47585793141) passed **60 Node tests and 3 Chromium browser tests**. The browser suite exercises the actual Diagnostics page with valid Settlement, Crime, Disaster and EventLog records and confirms that the unified report renders without mutating canonical data. The maintenance scheduler no longer attempts automatic repair through the absent `repairAllData()` API. Phase 2 establishes broad, tested first-pass coverage, not an exhaustive foreign-key inventory. Remaining work is legacy/imported-world fixtures and a product decision on whether EventLog's 5,000-entry retention cap is sufficient for long-term archival. Active place-level leader assignments are canonical and now have explicit reference, rank, term and pointer checks; inactive leader history is excluded. Government role/skill-at-appointment fields are validated as historical snapshots; eligibility is not recalculated against later-edited position requirements.

Work:
- Reconcile `js/diagnostics/data-audit.js` with `js/core/integrity.js` and domain-owned validators.
- Inventory IDs and references across characters/family, relationships, households/residences, locations/movement, settlements, government, culture/religion, roles/ranks/apprenticeship, education, industry, crime/vendettas, disasters/events, and historical records.
- Add checks for dangling references, duplicate IDs, invalid ownership/membership, hierarchy/genealogy cycles, and inconsistent reciprocal links where those concepts apply.
- Separate live-reference failures from intentional historical snapshots and reusable definitions.
- Report severity, affected record, reference field/target, domain owner, and whether a safe repair exists.
- Keep finders pure; keep repair orchestration explicit, previewable, and separately persisted.

Acceptance:
- Each reference class is either covered by a validator or explicitly documented as intentionally out of scope.
- Diagnostics accurately labels completeness checks versus integrity checks.
- Repair previews show exact changes and do not silently rewrite historical prose or snapshots.
- Fixtures cover clean, malformed, partially missing, and legacy-shaped worlds.

### Phase 3 — Shared architecture and lifecycle contracts (P2)

**Goal:** Reduce recurring integration failures caused by inconsistent bootstrap, tab, state, and transaction lifecycles.

Work:
- Audit shared tab registration and lifecycle across all manager pages: script load, registration, bootstrap, selected-record changes, rerender, refresh, teardown, and duplicate listener prevention.
- Standardise bootstrap dependency declarations and required-global checks without relying on accidental script order.
- Audit all production callers of `js/core/cross-domain-transaction.js`; confirm participant snapshots include canonical data, indexes, caches, and all reversible state.
- Ensure irreversible effects and notifications happen after commit; classify any external side effect that cannot be rolled back.
- Review storage cross-tab conflict handling and define a visible conflict/reload/keep-local policy for dirty local state.

Acceptance:
- Priority manager tab sets are tested in Chromium beyond mere file/ID presence; Government and Events have dedicated suites. Character Manager has a first-pass browser suite; its full modal/family/children/Culture/Matchmaker audit remains incomplete.
- Reinitialisation and selected-record changes do not duplicate listeners or leave stale context.
- Production transaction participants pass partial-apply, reverse rollback, rollback-failure, save-failure, and post-commit-error tests.
- Cross-tab conflicts cannot silently discard dirty edits.

### Phase 4 — Cross-domain integration and business-rule verification (P2)

**Goal:** Verify that connected systems agree on ownership, lifecycle, and reference semantics.

Work:
- Trace end-to-end workflows across household/residence, culture, religion, location/movement, government/settlement, education/apprenticeship, roles/ranks, industry, crime/law, and relationships.
- Verify create, edit, assign, move, delete, annual processing, import/export, and wipe paths where relevant.
- Check that each command updates all required domains through explicit APIs and that query/view-model layers do not mutate canonical state.
- Revisit historical findings only after reproducing them against current source and representative data.
- Continue the Character Manager audit in a controlled pass; focused first-pass tests now exist, but broad modal/family/children coverage is incomplete.

Acceptance:
- Each workflow has a documented owner, mutation path, dependent updates, and failure behaviour.
- Integration fixtures verify both sides of cross-domain relationships and deletion consequences.
- No domain relies on undocumented global mutation by another domain.

### Phase 5 — Browser/runtime verification and regression harness (P1/P2)

**Goal:** Establish evidence that the application actually works, rather than merely looking plausible in source files.

Work:
- Build a repeatable smoke-test route for every standalone manager page and the main application.
- Test script load order, missing globals, uncaught exceptions, tab availability, form save/reload, and navigation.
- Use representative populated-world fixtures, including older/imported data.
- Add failure injection for storage quota/write errors and transaction participant failures.
- Run the existing tests and record exact commands, environment, outcomes, and known limitations.
- Add CI checks for syntax, tests, and page/bootstrap smoke checks where the repository's deployment setup supports them.

Acceptance:
- A clean run is reproducible and documented.
- Browser checks cover each manager entry point, not just `index.html`.
- Test failures identify the responsible subsystem and do not depend on a developer's personal data.

### Phase 6 — UI, CSS, accessibility, and performance (P2/P3)

**Goal:** Remove avoidable interface inconsistency and presentation-layer fragility without destabilising working features.

Work:
- Reconcile the CSS audit against current stylesheets and active page entry points.
- Establish canonical shared manager-shell styles and explicit page-specific modifiers.
- Reduce JavaScript-owned presentation and generated class-name coupling where practical.
- Check responsive layouts, overflow, modal behaviour, focus/keyboard access, contrast, and theme consistency.
- Profile expensive renderers, repeated full-world scans, and avoidable rerenders only after correctness is stable.

Acceptance:
- Shared shell components have one canonical style owner.
- No unverified visual refactor removes or hides existing functionality.
- Representative pages work at desktop and mobile widths and across supported themes.
- Performance changes are supported by measurements.

### Phase 7 — Documentation reconciliation and maintenance governance (continuous)

**Goal:** Make repository documentation describe the current implementation rather than preserve contradictory historical snapshots.

Work:
- Maintain this plan as the phase/status source of truth.
- Update `docs/overall-systems-audit.md` with current findings, evidence level, resolved items, and remaining limitations.
- Reconcile `docs/maintenance-backlog.md`: remove only verified fixes, retain unresolved reports with status and reproduction details, and flag stale/unreproduced reports.
- Recheck `docs/css-styling-audit.md`, transaction audit, domain documentation, `reference/load-order.txt`, and `reference/repository-structure.txt` against current source.
- Correct contradictory statements, stale paths, outdated dependencies, and obsolete recommendations.
- Add links between the plan, audit reports, domain contracts, and test instructions.

Acceptance:
- No document labels a source-only check as runtime verification.
- Every open finding has a status, evidence, owner/area, and next action.
- Generated inventories are regenerated from the current repository tree.
- Historical reports remain clearly dated and cannot be mistaken for current status.

## Known findings at plan creation

| Priority | Finding | Current evidence/status |
|---|---|---|
| P1 | General data-wipe rollback may not restore every collection mutated by broad reference cleanup; a compensating save may persist partial cleanup. | Remediated and accepted: full canonical snapshot/restore, schema-backed reference cleanup, post-validation, 31 Node tests and 2 Chromium tests passed; the actual Diagnostics page and storage.js were exercised with a populated fixture. |
| P2 | Diagnostics data audit was a narrow completeness checklist; the documented integrity module was unfinished and had no public API. | Initial unified read-only report is now wired into Diagnostics. Coverage expansion and representative browser fixtures remain in Phase 2. |
| P2 | Audit documentation is internally stale: the 2026-11-28 report says family edges are read-only/unrepairable, while current source includes edge-removal/repair paths. | Confirmed source/documentation mismatch; verify exact semantics and tests before closing. |
| P2 | Existing transaction tests use synthetic participants and do not establish coverage of every production participant combination. | Test/source review; execution and production integration coverage remain unverified. |
| P2 | Manager tab lifecycle and bootstrap behaviour need end-to-end browser verification. | Architectural risk; static registration checks are insufficient. |
| P2/P3 | CSS duplication and JavaScript-owned presentation were previously reported. | Prior audit baseline; revalidate before treating as current defects. |
| P2 | Maintenance backlog includes historical reports that may no longer match current source or runtime. | Requires item-by-item reproduction and status reconciliation. |

## Existing work and scope boundaries

Previously audited or worked-on areas include Household, Culture, Religion, Location, Government, Settlement, Education, Roles, and Data Manager. Their earlier fixes and user-data safeguards must be preserved; this plan is not permission to repeat destructive repairs or reopen resolved issues without evidence.

The deeper Character Manager audit remains deferred. Shared dependencies may be inspected where necessary to verify another domain, but broad Character Manager changes are out of scope until a dedicated phase is agreed.

## Reporting format

For each phase, record:
- files and systems inspected or changed;
- finding and severity;
- exact behavioural cause;
- implementation decision and compatibility considerations;
- tests added and commands/results;
- browser/runtime verification performed or not performed;
- documentation updated;
- unresolved risks and next step.

A finding is **not resolved** merely because code was changed. It is resolved only when the intended behaviour is demonstrated at the appropriate verification level.


## Phase 1 implementation update — 2026-12-05

The first remediation set is now in place:
- Diagnostics wipes snapshot and restore the complete canonical data object, plus available RelationshipState and FamilyState closure state.
- Wipe post-validation checks all references recognised by the current typed-key classifier; historical provenance and reusable definitions have explicit preservation rules.
- Current-year changes restore the prior value and attempt a confirming save on failure.
- The shared CrossDomainTransaction coordinator no longer attempts compensating persistence after an incomplete participant rollback.
- Regression tests cover wipe rollback and transaction compensation safety.
- GitHub Actions now runs all Node regression tests. The run for `d42e20fe6c34046d8b39eb8a77342c8fc1968598` passed.

**Phase 1 is complete.** The actual Diagnostics page and storage.js passed Chromium tests against a representative populated-world fixture. Successful location deletion was persisted and verified after page reload; injected localStorage quota failures during character deletion restored canonical memory and left the previously stored world unchanged. Node tests cover the twelve wipe scopes and schema-backed cross-domain references. No user world was used.


## Phase 1 schema inventory update — 2026-12-05

A review of the canonical state and command shapes identified additional live references that the original suffix patterns missed: location-keyed settlement data, culture-keyed name lists, culture/religion location associations, culture religion associations, household enterprise/member lists, structured character professions, the master-profession pointer, institution-keyed education, active student/teacher/headmaster rosters, enterprise ownership/workers/wages, and Education taught roles. These forms now have explicit cleanup and regression fixtures.

The implementation is not described as an exhaustive schema parser. The documented inventory covers the source-backed persisted forms found in this review; future persisted fields must be added to the policy and tests. The actual Diagnostics page and storage.js have passed against a representative populated-world fixture.


## Phase 1 implementation status — 2026-12-05, latest

The Phase 1 implementation work is complete for the currently identified findings. The wipe path now covers the schema-backed associations discovered in the follow-up audit: location-keyed settlement data, culture-keyed name lists, institution-keyed character education, structured professions, taught-role arrays, household enterprise links, active school rosters, character-owned enterprises, worker IDs/wages, and the historical-versus-live distinctions documented in the reference policy. Character-owned private schools are protected by a preflight block rather than silently reassigned.

The shared transaction coordinator also avoids compensating persistence after an incomplete rollback. GitHub Actions passed the complete Node suite (**31 passed, 0 failed**) and the Chromium browser-storage suite (**1 passed, 0 failed**) for commit `a4eb8d3d8e727cd57318bb44aedbc27995f601dc`.

**Phase 1 acceptance:** passed. The Diagnostics page was exercised with a representative populated fixture, actual storage.js persistence, reload, and localStorage failure injection. This does not claim that every domain manager or every possible future persisted field has been exhaustively tested; the reference policy remains a maintained contract.


## Browser/localStorage regression — 2026-12-05

GitHub Actions run [47570969718](https://github.com/LadyBuu/Currents-V05/actions/runs/47570969718) passed both jobs:

- **Node regression suite:** 31 passed, 0 failed.
- **Chromium browser-storage suite:** 2 passed, 0 failed.

The browser suite exercises both the wipe script in isolation and the actual Diagnostics page with storage.js. It verifies a successful location wipe is persisted and survives page reload, then injects a QuotaExceededError during a character wipe and confirms canonical memory rollback plus preservation of the previously stored payload. The representative fixture includes characters, households, Education, Industry, Culture, locations, settlements, and event provenance.

**Phase 1 acceptance is complete.** Broader integration across every production manager remains continuing system maintenance; no user world was used for destructive testing.


## P1 reliability acceptance — complete

The FamilyCommands parse failure and stale cross-tab overwrite path are merged into `main` via PR #3, merge commit `894d512e9bb8bec90d28565465f8f31222fce695`. GitHub Actions run [48291334013](https://github.com/LadyBuu/Currents-V05/actions/runs/48291334013) passed both Node and Chromium jobs. The Node suite passed 63/63 tests; the Chromium browser-storage suite passed. The broader manager/browser audit remains a separate phase; the syntax test establishes parseability, not runtime correctness of every manager.


## P2 Events Manager facet clarity — 2026-12-09

The stale Disasters filename comment and nested HTML comments are corrected on branch `p2-events-facet-availability`. The Disasters renderer is `events-disaster-tab.js` (singular). The Educational facet remains in the catalog but is intentionally deferred; it now renders a specific unavailable message explaining that enrollment, graduation, and apprenticeship history are not yet combined into an Events timeline. The query stub returns the same reason. Node contract tests and a real-page Chromium test have been added. Final CI and merge are pending.


## P2 Events Manager facet clarity — accepted 2026-12-09

PR #5 was merged into `main` as `456e2b08ce51cc6a4295b50d7dfe12d554161803`. GitHub Actions run [48295320194](https://github.com/LadyBuu/Currents-V05/actions/runs/48295320194) passed both jobs: 66/66 Node tests and 7/7 Chromium browser tests. The Disasters renderer comment now names the actual singular script, malformed nested HTML comments are removed, and the Educational tab remains in the catalog with a specific unavailable message. The aggregate enrollment/graduation/apprenticeship timeline remains deferred; the tab no longer masquerades as a generic missing-script failure.


## P2 priority manager browser smoke coverage — 2026-12-09

PR #6 was merged into `main` as `c5c41170ff69b9303c372716d03e4ec04cb08ac6`. GitHub Actions run [48297438024](https://github.com/LadyBuu/Currents-V05/actions/runs/48297438024) passed 68/68 Node tests and 8/8 Chromium browser tests. The suite checks local script references, exact tab sets, tab activation, uncaught page errors, and failed local script responses for Household, Culture, Religion, Location, Settlement, Education, Role, and Data Manager. Government and Events are covered by their own dedicated real-page tests; Diagnostics has persistence/integrity browser coverage. The Location Manager empty-world pane deletion found by this suite was fixed and regression-tested. Character Manager remains excluded by the existing audit deferral; save/reload coverage remains open. Branch `p2-pin-test-dependencies` now adds an exact Node/Playwright manifest, lockfile, runtime version file, and CI `npm ci` workflow; verification is pending.


## P2 Location Manager empty-world tab routing — 2026-12-09

The first real-page manager smoke pass exposed that Location Manager replaced the complete `#panelContent` when no place existed, deleting all five panes after they had been created. The tab strip remained visible but its buttons could not route to a pane. Branch `p2-manager-page-smoke` now preserves the panes and delegates the no-selection message to TabManager's existing `no-context` empty state. Node and Chromium regressions cover the contract; final CI is pending.


**P2 manager smoke acceptance — complete for the priority set (2026-12-09):** PR #6 is merged as `c5c41170ff69b9303c372716d03e4ec04cb08ac6`; CI run [48297438024](https://github.com/LadyBuu/Currents-V05/actions/runs/48297438024) passed 68 Node and 8 Chromium tests. This is not a claim that every standalone page is covered: Character Manager remains deferred, and manager save/reload verification remains open. The reproducible test toolchain was subsequently accepted via PR #7.


## P2 reproducible regression toolchain — accepted 2026-12-09

PR #7 was merged into `main` as `52f642ce66b983163a8c7debf90e02f763d433d2`. GitHub Actions run [48298391087](https://github.com/LadyBuu/Currents-V05/actions/runs/48298391087) passed both Node and Chromium jobs on the final PR head. CI now uses Node `20.20.2` from `.nvmrc`, exact Playwright `1.65.2` with its matching `playwright-core`, a committed `package.json`/`package-lock.json`, strict engine enforcement, and `npm ci`. `tests/toolchain-contract.test.js` guards the manifest, lockfile, runtime pin, and workflow commands.

## P2 priority manager save/reload smoke — accepted 2026-12-09

PR #8 was merged into `main` as `2dad000977cc03bb5f54f3dcc1ab2434f47f6865`. GitHub Actions run [48321948575](https://github.com/LadyBuu/Currents-V05/actions/runs/48321948575) passed both jobs: **70/70 Node tests and 9/9 Chromium browser tests**. The new browser test opens Household, Culture, Religion, Location, Settlement, Education, Role, and Data Manager using their real page script stacks, changes the canonical current year, saves through `markDataDirty()`/`saveMasterData()`, reloads each page, and verifies that the saved value is hydrated again without uncaught page errors.

**Scope limit:** This verifies shared storage/bootstrap round trips across the eight priority managers. It does not claim that every domain-specific create/edit/delete form or command has been exercised. Character Manager remains deferred.


## P2 priority manager save/reload smoke — accepted 2026-12-09

PR #8 merged as `2dad000977cc03bb5f54f3dcc1ab2434f47f6865`; CI run [48321948575](https://github.com/LadyBuu/Currents-V05/actions/runs/48321948575) passed 70 Node and 9 Chromium tests. All eight priority manager pages now have a real-page save/reload round-trip check through the production storage module. Domain-specific CRUD persistence and the deferred Character Manager audit remain open.


## P2 production transaction participant verification — first workflow accepted 2026-12-09

PR #9 merged into `main` as `401f04041198b20d794712b6e5629555b1f7ed33`. GitHub Actions run [48325332253](https://github.com/LadyBuu/Currents-V05/actions/runs/48325332253) passed **74/74 Node tests and 9/9 Chromium tests**. Industry owner succession now rejects failed enterprise updates, checks every restore, preserves rollback metadata, and commits deferred Household sale notifications only after the coordinator commits. Sale proceeds use a full Household snapshot so rollback restores metadata as well as wealth. The Node integration harness loads the real transaction coordinator and IndustryCommands module.

This is one production workflow, not acceptance of the full 16-call-site inventory. Continue through the remaining Character, Location, Education, Industry, Household, and Role participants, with tests for partial apply, rollback failure, persistence failure, and post-commit notification ordering.


## Browser regression suite recovery — 2026-12-29

The complete Node and Chromium suites now pass together on `main` commit `3092872872d9dd2b9294d4b40ec879069d370059`. GitHub Actions run [52605805119](https://github.com/LadyBuu/Currents-V05/actions/runs/52605805119) completed successfully: both `node-tests` and `browser-storage-tests` jobs passed. This resolves the earlier CI-01 verification blocker. The previously reported Data Manager tab-count and readiness failures did not reproduce in this complete run; no timeout was loosened and no production Data Manager behaviour was changed to mask them. The added Surprise Me location-priority regression assertions also pass in the Node suite. CI-01 has therefore been removed from the active maintenance backlog. This is suite-level regression verification, not a claim that every Data Manager workflow has exhaustive CRUD coverage.


## Character-picker consistency pass — 2026-12-29

UI-02 is complete. Matchmaker Romance rows and the shared staff-candidate renderer used by household and residence staff assignment now use `CharacterPickerKit` identity markers. Residence character-owner selection, rank assignment and role assignment already use the shared selector. Domain-specific staff role/skill indicators and Matchmaker age/relationship/location rules remain local by design. Regression tests cover the shared marker calls and owner selector integration. GitHub Actions run [52607439614](https://github.com/LadyBuu/Currents-V05/actions/runs/52607439614) passed both Node and Chromium browser-storage jobs.


## Shared manager-shell CSS reconciliation — 2026-12-29

The ownership inventory confirmed that every audited manager page loads `css/manager-shell.css` after `css/common.css`. The shell stylesheet owns the modern topbar, toolbar button, responsive tab-rail and two-row header presentation, but Data Manager still carried an older complete `.topbar` and `.panel-tabs` implementation in `css/data-manager.css`. Those duplicate blocks have been removed; Data Manager retains its page frame and content styles. `common.css` is not being stripped wholesale because it remains the compatibility baseline for pages that do not load the manager shell. Local sidebar rules are still mixed between true manager-specific presentation and duplicated structure, so those need a controlled per-manager pass. The CSS cleanup commit is `74066d7105578cc63dc23912ab84989a7c072c07`; its Node/Chromium workflow is pending. UI-01 remains open until all shared component ownership and responsive manager behaviour are verified.


The next UI-01 pass centralised the shared workspace layout selectors in `css/manager-shell.css`: `.app-layout`, `.sidebar`, `.sidebar-header`, `.sidebar-header h3`, `.sidebar-list`, `.main-panel`, `.tab-content-wrapper` and `.tab-pane`. Duplicate base blocks were removed from `character-manager.css`, `culture-manager.css`, `education-manager.css`, `role-manager.css`, `household-manager.css` and `religion-manager.css`. Page-specific sidebar search/filter styling, content components, and responsive overrides remain in their page stylesheets. The Data Manager-only topbar/tab cleanup has passed Node and Chromium checks; workflow for this broader layout move is pending. Settlement and Government use `.locations-sidebar` and remain separate pending a deliberate shared abstraction that respects their location-tree structure.


The next UI-01 pass centralised the mobile positioning, off-canvas transform and open state for the shared location-tree drawer in `css/manager-shell.css`. Government, Settlement and Location now retain only their page-specific mobile workspace direction and overlay/content rules. The Location Manager mobile contract test was updated to assert the shared owner rather than a local duplicate. Existing Government and Settlement browser tests exercise opening, backdrop dismissal and Escape dismissal. The prior broad manager-shell workflow (run 52610256129) completed successfully for both Node and Chromium browser-storage jobs; this new CSS ownership change still requires a fresh workflow before UI-01 can be closed.


## UI-01 mobile drawer ownership update — 2026-12-29

The shared mobile off-canvas drawer contract is now centralised in `css/manager-shell.css` for standard `.app-layout > .sidebar` managers, the `#locationsSidebar` drawer used by Government, Settlement and Location Manager, the Family Tree `#characterSidebar` drawer and the generic sidebar template's `#locationsSidebar` drawer. The shell owns fixed positioning, viewport height, off-canvas transform, visible state, width constraints, safe-area bottom padding, overscroll containment, backdrop visibility/positioning, reduced-motion transition handling and burger-button `aria-controls`/`aria-expanded` synchronisation. Page-specific backdrop shades are preserved through a CSS custom property. Duplicate positioning/open-state blocks were removed from Character, Culture, Education, Household, Religion and Role Manager stylesheets, from Family Tree's inline stylesheet, and from the generic sidebar template's inline stylesheet. Repeated backdrop visibility/positioning rules were also removed from those managers and templates; only page-specific backdrop shade variables remain. Education retains its page-specific safe-area top padding; each page retains its own workspace direction, overlay and content layout. A Node contract test now asserts that the six standard managers and Family Tree defer drawer positioning and open state to the shared shell. Browser coverage exercises drawer open/backdrop-close behaviour across the manager set. The earlier Location Manager test's undefined CSS variable was also corrected. Final acceptance: GitHub Actions run [52617500976](https://github.com/LadyBuu/Currents-V05/actions/runs/52617500976) passed Node and Chromium regression jobs. Browser coverage verifies drawer opening/backdrop dismissal at 360px and 768px, shared width/stacking geometry and desktop layout restoration at 1024px. **UI-01 is accepted and closed.** Full screenshot comparisons across all named themes remain part of the broader CSS visual audit.


## UI-01 final acceptance — 2026-12-29

UI-01 is complete on `main`. GitHub Actions run [52617500976](https://github.com/LadyBuu/Currents-V05/actions/runs/52617500976) passed the Node and Chromium regression jobs. The browser test exercises mapped manager drawers at 360px and 768px, checks fixed positioning, width and stacking order, verifies backdrop dismissal and confirms normal desktop positioning at 1024px. The shared manager shell also synchronises burger-button accessibility state. Remaining full-theme screenshot comparison belongs to the broader CSS visual audit and does not reopen this ownership item.
