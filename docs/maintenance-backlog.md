# Maintenance Backlog

**Last reconciled:** 2026-12-30 (backlog cleanup and priority reset)  
**Source of truth:** [Repository Audit and Remediation Plan](repository-audit-action-plan.md)  
**Whole-app manual configuration audit:** [Manual Configuration and Feature-Gap Audit](manual-configuration-audit-2026-12-29.md)  
**Architecture and risk context:** [Overall Systems Audit](overall-systems-audit.md)

This is the active backlog only. Completed work is removed from active sections; implementation history belongs in audit reports, subsystem guides and GitHub commits. Task IDs are unique and never reused.

## P1 — Immediate core workflows

### CHAR-01 — Complete Character Manager workflow verification

- **Status:** Partial audit complete; full interaction coverage remains open.
- **Already fixed:** Stale character cache, broken Delete/Kill paths, role/rank hydration and Government office release on death/deletion.
- **Work:** Systematically test every visible Character Manager button and workflow, including modal submit/cancel paths, validation failures, family and children flows, Culture mortality and Matchmaker actions. Verify success/error feedback and reload persistence in Chromium. Record a button-by-button coverage matrix and fix defects found.
- **Acceptance:** Every visible action has a verified working path, validation/cancellation behaviour and truthful result. No action silently leaves partially updated domain state.

### ROLE-ELIG-01 — Exclude designated roles from automated matchmaking

- **Status:** Approved; implementation not started.
- **User need:** Characters holding roles marked as celibate or otherwise ineligible must not be selected by automated romance matching.
- **Work:** Add a role-level exclusion setting and enforce it consistently in Matchmaker candidate discovery, surprise matches and all automatic partner-generation paths.
- **Boundary:** Applies only to automated matchmaking. Manual relationship creation remains available. Existing relationships are not invalidated, and acquiring the role does not end an existing romance or marriage.
- **Acceptance:** A character is excluded while holding any role with the setting and becomes eligible again when no held role has it. Tests cover multiple roles, role changes, Matchmaker, surprise matches and manual relationship creation.

### EDU-01 — Graduation transaction boundary

- **Status:** Open.
- **Work:** Define the transaction boundary across EducationState, CharacterCommands/CharacterState, RoleCommands and EducationHistory. Add batch character writes and deferred notifications; make history/reputation side effects explicit; test rollback at every failure point.
- **Acceptance:** A failed graduation cannot leave partial character, role, institution or history mutations persisted or later saved accidentally.


### EDU-02 — Annual Education pipeline transaction

- **Status:** Open; depends on EDU-01.
- **Work:** Define the annual Education workflow across learning, graduation, Settlement budget allocation, school finances and persistence. Use one explicit transaction boundary or durable stages with truthful partial-completion results. Verify every participant and compensation result.
- **Acceptance:** Injected failures at each stage produce a consistent committed or rolled-back state. No final save occurs outside the declared boundary.

## P2 — Annual processing and economy decisions

### ANNUAL-01 — Full annual processing workflow

- **Status:** Needs current call-site revalidation and UI design.
- **Evidence:** `js/events/annualProcessing.js` exports `processFullAnnualUpdate()` and `processAnnualUpdate()`. Existing household year-by-year catch-up is not equivalent to a coordinated annual workflow.
- **Work:** Recheck current call sites. If still uninvoked, design a deliberate annual-processing action with preview, confirmation, progress, result report and failure handling. Never trigger a world-wide annual update implicitly on page load.
- **Acceptance:** One documented user action runs the annual pipeline exactly once for the selected year and reports partial failures accurately.

## P2 — General institution employment and role eligibility

### ECON-FLOW-01 — Define visible economy outcomes and annual money movement

- **Status:** Deferred until the core workflow priorities are complete. Source audit is complete; implementation policy is undecided.
- **User need:** The economy should visibly explain whether households become richer or poorer over time, whether enterprises retain or distribute profits, whether taxes are actually collected, and whether settlement treasuries gain or lose money.
- **Completed discovery:** [Cross-domain Economy and Money-Flow Audit](cross-domain-economy-money-flow-audit-2026-12-30.md) documents the current separation between projections and domain-owned annual processing.
- **Design direction:** Start with the information users need to see and the outcomes the simulation should produce. Define household wealth progression, enterprise retained profit/owner income, tax assessment versus collection, settlement receipts and spending, and annual reporting. Choose the simplest model that makes those outcomes consistent and understandable.
- **Explicitly not required at this stage:** A universal double-entry accounting platform, a bank-style account hierarchy, or a complex transaction framework. The [Canonical Money-Flow and Annual Ledger Design](canonical-money-flow-and-annual-ledger-design-2026-12-30.md) is exploratory reference material only, not an approved architecture or implementation prerequisite.
- **Next work:** Write a short economy behaviour specification with examples for a profitable private enterprise, a public enterprise, an employed household, a household with no income, tax collection, and a settlement running a surplus or deficit. Identify which existing annual processors can be reused. Only then define the minimum persistence and retry safeguards required.
- **Acceptance:** Each example has an explicit, understandable outcome; projections are clearly distinguished from actual changes; household and settlement year-to-year balances can be explained; the same income or tax is not counted twice. Complexity is justified by a demonstrated simulation requirement.


### ROLE-EMP-01 — Institution-linked role employment

- **Status:** Planned feature; architecture required before implementation.
- **User need:** Support roles such as priests assigned to a specific church, with employment, wages and a clear separation from the religion's overall leader. The same mechanism should support other institutions and places of work.
- **Current state:** Role definitions have base salary and character profession assignments have salary participation/overrides. Religion places of worship separately store head-clergy and clergy character references. These systems are not connected by a general employer/assignment relationship; the clergy list does not create a role assignment or paid employment.
- **Work:** Design a reusable institution-employment model. A role may optionally reference a religion or other qualifying organisation/category and declare its assignment target type. A character's held role should support a distinct employer/institution reference (for example, a place-of-worship ID), employment dates/status and wage handling through existing salary infrastructure. Do not reuse the profession's education/institution reference, which records where the profession was learned. Keep institution employment separate from organisation-wide leadership.
- **Acceptance:** A character can hold a religion-associated role, be assigned to a particular place of worship, and receive wages through the normal economy; the religion's leader remains a separate relationship. The design supports non-religious institutions without priest-specific code, validates employer references, and handles reassignment/termination without orphaned employment records.

### EMP-AGG-01 — Unified employment and payroll aggregation across domains

- **Status:** Partially implemented; remaining scope is Government and Education employment/payroll integration and consistent pay-period semantics.
- **Completed:** Settlement counts enterprise workers, self-employed people and household service workers. Person-level counts are deduplicated. Self-employment does not require an Enterprise. Household service wages contribute to job-level payroll. Industry's calculated worker-level `totalWages` is used, preserving individual wage overrides. Government salary requirements are explicitly annual G.
- **Remaining work:** Include active Government appointments and paid Education appointments in Settlement employment/payroll reporting. Define teacher/headmaster wage terms rather than treating operating allowances as salaries. Standardise wage periods and employer classification. Keep unpaid appointments out of wage totals; preserve job-level payroll while deduplicating person-level headcounts. Define handling of ended, suspended, transferred and backdated employment.
- **Reference:** [Job and Role Employment Audit](job-role-employment-audit-2026-12-29.md).
- **Acceptance:** Government employees and explicitly paid teachers/headmasters appear in the correct settlement's employment totals. Wage totals use annual G consistently; unpaid roles do not inflate payroll; multiple jobs do not inflate person counts; no worker is counted twice. Tests cover each source domain and combined settlement totals.
- **Boundary:** Settlement consumes read-only employment aggregates. Source managers remain responsible for employment records and payroll terms. This task does not implement payroll disbursement.
### ROLE-ELIG-01 — Role-level exclusion from automated matchmaking

- **Status:** Planned feature; approved behaviour.
- **User need:** Some roles (for example, a celibate priesthood) should prevent their holders from being selected by automated romance systems without preventing user-authored relationships.
- **Work:** Add a role-level boolean such as excludeFromAutomatedMatchmaking (UI label: **Exclude from automated matchmaking**). Centralise eligibility evaluation so Matchmaker candidate discovery, surprise matches and every automatic partner-generation path exclude a character if any currently held role has this flag. Treat the restriction as active only while the character holds the relevant role.
- **Explicit boundary:** Do not block or hide characters from user-directed romance/relationship creation in Character Manager. Do not invalidate existing relationships, and do not automatically end romances or marriages when the role is acquired. The flag must not be enforced as a blanket relationship-command validation rule.
- **Acceptance:** Automated candidate lists and generation consistently exclude affected characters; characters become eligible again when no held role carries the restriction; manually directed romance remains available. Add tests for multiple roles, role acquisition/removal, Matchmaker, surprise matches and manual Character Manager actions.
- **Future extensibility:** Keep this as an automated-eligibility policy, separate from employment. Do not conflate romantic matching with marriage generation, reproduction or pregnancy; those may require independent policy settings if requested later.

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

### UI-02 — Character picker consistency outside Character Manager

- **Status:** In progress; Matchmaker Romance identity markers now use the shared CharacterPickerKit. Role and rank assignment already open the shared character selector; remaining review is residence staff/owner candidate lists and any other bespoke pickers.
- **Verification:** Regression tests cover Matchmaker markers, shared staff markers and residence owner selector integration. GitHub Actions run [52607439614](https://github.com/LadyBuu/Currents-V05/actions/runs/52607439614) passed both Node and Chromium browser-storage jobs.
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

## P1 — Economic consistency and currency

### ECON-01 — Annual monetary semantics, Settlement cost audit and G currency standard

- **Status:** G currency standardisation implemented and regression-verified; Industry unnamed payroll is now included in enterprise summaries with regression coverage. Annual salary semantics and configurable operating-cost work remain open.
- **Decision:** All salaries and wages are annual amounts. All currencies are standardised to `G`. Recurring transfer schedules may still be weekly/monthly/annual because that describes transfer dates, not salary units. Specialised calculations such as Government position salary formulas remain in place, but their output is annual.
- **Confirmed findings:** New Character employment records now store annual G salary values without frequency metadata; existing frequency-bearing records retain legacy annualisation compatibility; recurring payments default to EUR and permit arbitrary ISO-style currency codes; Settlement feature definitions hardcode one-off construction costs and annual maintenance amounts; Settlement income calculations embed population and trade coefficients; Education has institution-type public funding allowances and private-school expenses of 15 per teacher, 2 per student for maintenance and 1 per student for specialised schools (not salaries); Industry's enterprise summary previously omitted `otherPayroll` from total wages, now fixed and regression-tested.
- **Work:** **Completed:** Shared G-only currency utility; G defaults and validation for Character accounts and employment, recurring transfers, wealth assets and Industry valuations; fixed/read-only currency controls; G display across Character, Economy, Industry, Household, Education, Government, Settlement and Role surfaces; schema v7 migration and storage-normalizer canonicalisation for stored currency-bearing records, including legacy envelope-less imports. Migration preserves all numeric amounts and stores the former code in `legacyCurrency`, with no invented exchange rate. Node regression CI passed 332/332 tests ([run 52627731471](https://github.com/LadyBuu/Currents-V05/actions/runs/52627731471)); Chromium browser-storage CI passed after the fixed-G UI test was updated ([run 52627586871](https://github.com/LadyBuu/Currents-V05/actions/runs/52627586871)). **Completed in part:** Character Skills now records annual G salary directly, without frequency/hour inputs; existing frequency-bearing employment records remain compatible and display annualised values. Extend the annual contract to all remaining salary sources and decide/document any legacy migration before changing stored historical values. Audit Settlement across all tabs and calculations for hardcoded monetary amounts and coefficients, including construction, feature maintenance, taxes, tariffs, budgets, debt, actual spending, government salaries, prosperity and crime-related financial effects. Trace Education's teacher allowance and other institutional operating expenses to source calculations. Classify each numeric value as user-entered contract/transaction, one-off price, recurring operating expense, economic coefficient or non-monetary constant. Replace universal hardcoded operating expenses with configurable/scalable formulas where appropriate, potentially percentage-based, with an explicit base and zero/missing-base behaviour. Do not mechanically convert legitimate user-entered amounts or all coefficients into percentages. Preserve specialised Government salary formulas and document their annual output. **Completed:** Reconciled Industry payroll summaries so `otherPayroll` contributes to total annual wages and annual profit; invalid negative/non-finite values are rejected, with regression tests. Continue the remaining Industry expense-unit review.
- **Acceptance:** Every monetary field has a documented unit and currency; all salary/wage amounts are annual G; all supported currency values/defaults/formatters use G; legacy records are migrated safely with their previous code retained and amounts unchanged; recurring expenses have explicit periods and scalable/configurable rules; Settlement monetary assumptions are centralised or user-configurable with documented rationale; Education has no universal arbitrary per-teacher operating expense; Industry payroll/expense totals are consistent. Regression tests cover migration, calculations, validation, UI display and cross-manager aggregation. Full Node and Chromium CI passes.
- **Reference:** [Economic Values, Settlement Costs and Currency Audit](economic-values-settlement-currency-audit-2026-12-29.md).

## Backlog rules

1. Keep only active, unresolved or decision-required work in this file. Remove completed items instead of retaining them as clutter.
2. Record completed implementation and verification in the relevant audit or subsystem guide when useful.
3. Distinguish source inspection, Node tests, Chromium tests and real-world data verification.
4. Do not close a task because a file, function, tab ID or renderer exists. Verify the actual user workflow.
5. Update the [Manual Configuration and Feature-Gap Audit](manual-configuration-audit-2026-12-29.md) when a missing editor is implemented or a new one is found.

