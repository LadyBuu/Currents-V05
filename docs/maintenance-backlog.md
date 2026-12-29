# Maintenance Backlog

**Last reconciled:** 2026-12-29  
**Source of truth:** [Repository Audit and Remediation Plan](repository-audit-action-plan.md)  
**Whole-app manual configuration audit:** [Manual Configuration and Feature-Gap Audit](manual-configuration-audit-2026-12-29.md)  
**Architecture and risk context:** [Overall Systems Audit](overall-systems-audit.md)

This is the active backlog only. Completed work and superseded reports have been removed rather than left mixed in with current tasks. Historical implementation evidence remains in the relevant audit documents and GitHub commits.

## P1 — Missing manual configuration controls

### SET-01 — Settlement government type editor

- **Status:** Confirmed missing.
- **Evidence:** `SettlementGovernmentCommands.setGovernmentType()` and the government-type definitions exist, but no Settlement Manager editor calls the command. The Data Manager Government Types tab edits definitions, not a selected settlement's government.
- **Work:** Add a settlement-level selector with transition validation and clear feedback. Theocracy must require a valid active state religion.
- **Acceptance:** Users can view and change the selected settlement's government type through the UI; invalid transitions are rejected with an actionable explanation; save/reload preserves the value.

### SET-02 — Settlement budget allocation editor

- **Status:** Confirmed missing.
- **Evidence:** `SettlementFiscalCommands.setBudgetAllocation()` exists for education, government salary, infrastructure and military allocation fields. The Budget and Spending modals are read-only; the Settlement UI has no call to the allocation command.
- **Work:** Add a dedicated allocation editor. Keep allocation policy separate from actual spending and calculated annual expenses. Show units, constraints, totals and the allocation year.
- **Acceptance:** Users can edit all four allocation fields; invalid totals/values are rejected by domain validation; save/reload preserves the allocation.

### SET-03 — Direct Settlement rank override

- **Status:** Product decision required; not yet classified as a defect.
- **Evidence:** `SettlementRankCommands.setSettlementRank()` exists, but Settlement Overview exposes only eligibility-based one-tier upgrades.
- **Decision/work:** Decide whether administrators need an explicit rank override for exceptional/imported worlds. If yes, add a separate override action with a reason field; do not blur it with the normal Upgrade action.

## P1 — Cross-domain correctness and annual workflows

### EDU-01 — Graduation transaction boundary

- **Status:** Open.
- **Work:** Define the transaction boundary across EducationState, CharacterCommands/CharacterState, RoleCommands and EducationHistory. Add batch character writes and deferred notifications; make history/reputation side effects explicit; test rollback at every failure point.
- **Acceptance:** A failed graduation cannot leave partial character, role, institution or history mutations persisted or later saved accidentally.

### EDU-02 — Annual Education pipeline transaction

- **Status:** Open; depends on EDU-01.
- **Work:** Include learning, graduation, settlement budget allocation, school finances and final persistence in one defined transaction or explicit durable stages with truthful partial-completion results. Check every participant and compensation result.
- **Acceptance:** Injected failures at each stage produce a consistent committed or rolled-back state. No final save occurs outside the declared boundary.

### ANNUAL-01 — Full annual processing workflow

- **Status:** Needs current call-site revalidation and UI design.
- **Evidence:** `js/events/annualProcessing.js` exports `processFullAnnualUpdate()` and `processAnnualUpdate()`. The previous audit found no complete manager workflow invoking it; Household's year-by-year economy catch-up is not equivalent to full annual processing.
- **Work:** Recheck current call sites. If still uninvoked, design a deliberate annual-processing action with preview, confirmation, progress, result report and failure handling. Never trigger a world-wide annual update implicitly on page load.
- **Acceptance:** One documented user action runs the annual pipeline exactly once for the selected year and reports partial failures accurately.

### TX-01 — Remaining cross-domain transaction participant inventory

- **Status:** Open.
- **Work:** Complete the field-by-field participant audit for remaining transaction call sites. Record every canonical owner, closure-backed state, notification, persistence boundary, snapshot/restore contract and compensation path.
- **Acceptance:** Each multi-domain mutation has an explicit transaction contract and failure-injection coverage. Existing local transaction fixes do not count as completion of the full inventory.

## P2 — Domain modelling and historical correctness

### EDU-03 — Mandatory multi-award degree pathways

- **Status:** Confirmed model limitation.
- **Evidence:** A degree currently stores one `qualificationLevel` and one `qualificationTitle`. It cannot model a mandatory sequence of separately awarded qualifications, such as a Bachelor's followed by a Master's.
- **Work:** Design staged awards and progression rules before extending the editor. Define award timing, exit awards, transcript/history representation, and backward migration for existing single-award degrees.
- **Acceptance:** A student can progress through a multi-stage programme and receive each mandatory award exactly once, with correct history and qualification state.

### DISASTER-01 — Backdated disaster effects use incomplete historical state

- **Status:** Open.
- **Known gaps:** Later moves and biological children are accounted for, but later marriages and jobs are not consistently excluded when evaluating a disaster in an earlier year. Structural damage is applied to current features rather than reconstructing what existed in the disaster year.
- **Work:** Define the historical snapshot rules for residents, relationships, employment and infrastructure. Apply effects against the state that existed in the disaster year.
- **Acceptance:** A later-created relationship, job, residence or feature cannot alter the historical affected population or damage result for an earlier disaster.

### CHAR-01 — Complete Character Manager workflow verification

- **Status:** Partial audit complete; workflow coverage remains open.
- **Already fixed:** stale character cache, broken Delete/Kill paths, role/rank hydration and government-office release on death/deletion.
- **Remaining:** Exercise every modal submit path, family and children flows, Culture mortality and Matchmaker workflows in Chromium. Verify success, validation failure, cancellation and reload persistence.
- **Acceptance:** Every visible action has a tested submit path and truthful success/failure result. No action silently mutates only part of its domain state.

### DATA-01 — Legacy/imported-world integrity fixtures and EventLog retention

- **Status:** Open.
- **Work:** Add clean, malformed, legacy and partially missing fixtures for imported worlds across Government, Education, Settlement, Crime/Vendetta, Disaster, EventLog and cross-domain references. Decide whether the 5,000-entry EventLog cap is sufficient or whether archival/export is required.
- **Acceptance:** Integrity diagnostics produce stable findings for representative legacy/imported saves without mutating data. Retention policy is documented and tested.

## P2 — Integration and maintainability

### INTEROP-01 — Verify Story/Currents real-data round trip

- **Status:** Both directional import/export actions and persistent source references are implemented; real-data browser verification remains open.
- **Work:** Test Story → Currents, Currents → Story and a repeat round trip with a disposable dataset. Cover duplicate and renamed names, missing dates, multiple/ended parent links, unsupported fields and unrelated data preservation.
- **Acceptance:** No duplicate characters or family links; source IDs resolve renamed characters; unrelated records remain unchanged; unsupported/lossy fields are reported. Do not claim lossless interoperability before the matrix passes.
- **Reference:** [Cross-app interoperability plan](cross-app-interoperability-plan.md).

### UI-01 — Shared manager-shell CSS has duplicate owners

- **Status:** Open.
- **Work:** Reconcile shared topbar, sidebar, content pane, sub-tab strip and toolbar button rules into their canonical shared stylesheet. Keep only explicitly scoped manager differences in local stylesheets. Remove trailing duplicate baselines and numbered inline classes where safe.
- **Acceptance:** Each shared shell component has one canonical owner; manager-specific variations are explicit; appearance remains consistent across themes and responsive breakpoints.

### UI-02 — Character picker consistency outside Character Manager

- **Status:** Open.
- **Work:** Apply the shared picker markers/filters to the remaining picker contexts identified in the Character Manager pass: residence staff/owner lists, Matchmaker, rank and role selects. Check whether each picker actually benefits from the shared kit rather than applying it mechanically.
- **Acceptance:** Equivalent character pickers expose consistent identity markers and relevant filters without changing their domain-specific selection rules.

### UI-03 — Dashboard information architecture

- **Status:** Awaiting author decision.
- **Work:** Propose a revised dashboard grouping and hierarchy before changing layout. Preserve all current manager entry points and mobile usability.
- **Acceptance:** The proposed grouping and prominence of primary tools are agreed before implementation.

### FEATURE-01 — Dashboard Bulk Importer

- **Status:** Explicitly marked Coming soon in `index.html`; not implemented as an available workflow.
- **Scope shown in the dashboard:** Batch character import from CSV/Excel with column mapping.
- **Work:** Confirm whether this feature remains wanted. If retained, define supported columns, preview/mapping, validation, duplicate handling, error reporting and additive-import safety before implementation.

## P2 — Requires world data

### DATA-02 — Government department has a missing location reference

- **Status:** Cannot repair safely without the affected world export.
- **Reported reference:** Department `govdept_1793726612099_zrwc3r9h` references missing location `place_1793720585683_27cg89lg`.
- **Work:** Inspect the actual exported world, determine whether the location was deleted or its ID changed, repair the record consistently, and retain an integrity check to prevent recurrence.

## Verification blocker

### CI-01 — Browser-storage regression workflow currently failing

- **Status:** Open; Node job passes, browser-storage job fails.
- **Evidence:** Workflow [52594949859](https://github.com/LadyBuu/Currents-V05/actions/runs/52594949859) on commit `233bc74de95174a234d7e93b1f84e9204bce6b47`: Node regression job passed; browser-storage regression job failed; Pages deployment passed in [52594948691](https://github.com/LadyBuu/Currents-V05/actions/runs/52594948691).
- **Work:** Retrieve the browser job log and identify the failing test before attributing the failure to any recent code change. Re-run after correction.
- **Acceptance:** Both Node and Chromium jobs pass on the same commit.

## Backlog rules

1. Keep only active, unresolved or decision-required work in this file. Remove completed items instead of retaining them as clutter.
2. Record completed implementation and verification in the relevant audit or subsystem guide when useful.
3. Distinguish source inspection, Node tests, Chromium tests and real-world data verification.
4. Do not close a task because a file, function, tab ID or renderer exists. Verify the actual user workflow.
5. Update the [Manual Configuration and Feature-Gap Audit](manual-configuration-audit-2026-12-29.md) when a missing editor is implemented or a new one is found.
