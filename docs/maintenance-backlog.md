# Maintenance Backlog

**Last reconciled:** 2026-12-30 (after cross-domain economy and money-flow audit)  
**Source of truth:** [Repository Audit and Remediation Plan](repository-audit-action-plan.md)  
**Whole-app manual configuration audit:** [Manual Configuration and Feature-Gap Audit](manual-configuration-audit-2026-12-29.md)  
**Architecture and risk context:** [Overall Systems Audit](overall-systems-audit.md)

This is the active backlog only. Completed work and superseded reports have been removed rather than left mixed in with current tasks. Historical implementation evidence remains in the relevant audit documents and GitHub commits.

## P1 — Cross-domain correctness and annual workflows

### ECON-FLOW-01 — Reconcile cross-domain money flows and annual settlement

- **Status:** Open; source-level audit complete. See [Cross-domain Economy and Money-Flow Audit](cross-domain-economy-money-flow-audit-2026-12-30.md).
- **Design:** Complete at proposal level; no code or economy behaviour changed. See [Canonical Money-Flow and Annual Ledger Design](canonical-money-flow-and-annual-ledger-design-2026-12-30.md). Policy decisions remain open before implementation.
- **User need:** Enterprise and household wealth, Government receipts/payroll, Education finances and Settlement treasury figures should represent a coherent economy. A profitable enterprise should not appear to fund unrelated balances unless an explicit transfer policy says so; projected income must not be mistaken for collected cash.
- **Current state:** Settlement Economy is a read-only projection; its annual processor applies debt interest only and does not settle calculated taxes, spending or surplus. Industry annual processing updates enterprise-owned wealth/debt but does not itself distribute profit to character/household owners or remit public-enterprise profit. Household annual processing updates household wealth from its own income/expense calculation and processes recurring transfers, but ownership and distribution of enterprise retained profit need a consistent policy. Government has annual salary/tax stages and a one-time household salary-credit helper, but requirements, actual disbursements, Settlement payroll estimates and payment history are not reconciled. Education finance UI is a projection; annual school finance mutations and Settlement budget allocations are separate. The full annual orchestrator includes several domains but does not invoke Settlement or Industry annual processors in the inspected implementation. Its household annual-economy call also does not forward the orchestrator's explicit year.
- **Work:** Define canonical account ownership and a balanced transaction/ledger contract. Specify enterprise retained earnings, owner distributions and public remittance; tax bases, collection destinations and duplicate-collection prevention; payroll periods and idempotent disbursements; public budget allocation versus actual expenditure; Education funding, tuition, school profit and teacher payroll; and Settlement treasury opening/closing balances. Reconcile all domain processors under one explicit annual close with year propagation, preview/confirmation, idempotency, transaction boundaries, per-domain results and partial-failure recovery. Keep projections separate from actual collected/paid/transferred amounts. See the audit for source findings and recommended sequencing.
- **Acceptance:** Every transfer has a matching debit and credit, one currency and an explicit period. Projections never mutate balances. Retrying annual work cannot duplicate payments or collections. Enterprise profit, owner income, household wealth, Government receipts, Education accounts and Settlement treasury reconcile without omissions or double-counting. Settlement reports show projected versus actual figures and opening versus closing balances. Tests cover ownership types, profitable/loss-making enterprises, taxes, payroll, school finance, deficits, retries and partial failures.


### EDU-02 — Character education history and graduation literacy
- **Status:** Implemented
- **Work:** Record withdrawals in each character's education history as well as the institution history. On graduation, raise literacy to at least 15 percentage points per completed institution, capped at 100%, and set the existing literate flag at the 30% threshold. Do not award literacy for withdrawals.
- **Acceptance:** The Character Skills tab displays withdrawn schools with year and reason; graduation progression is derived from completed education records and cannot be double-awarded.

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

## P2 — General institution employment and role eligibility

### ROLE-EMP-01 — Institution-linked role employment

- **Status:** Planned feature; architecture required before implementation.
- **User need:** Support roles such as priests assigned to a specific church, with employment, wages and a clear separation from the religion's overall leader. The same mechanism should support other institutions and places of work.
- **Current state:** Role definitions have base salary and character profession assignments have salary participation/overrides. Religion places of worship separately store head-clergy and clergy character references. These systems are not connected by a general employer/assignment relationship; the clergy list does not create a role assignment or paid employment.
- **Work:** Design a reusable institution-employment model. A role may optionally reference a religion or other qualifying organisation/category and declare its assignment target type. A character's held role should support a distinct employer/institution reference (for example, a place-of-worship ID), employment dates/status and wage handling through existing salary infrastructure. Do not reuse the profession's education/institution reference, which records where the profession was learned. Keep institution employment separate from organisation-wide leadership.
- **Acceptance:** A character can hold a religion-associated role, be assigned to a particular place of worship, and receive wages through the normal economy; the religion's leader remains a separate relationship. The design supports non-religious institutions without priest-specific code, validates employer references, and handles reassignment/termination without orphaned employment records.

### EMP-AGG-01 — Unified employment and payroll aggregation across domains

- **Status:** Partially implemented. Enterprise workers, self-employment and household service employment are now included in Settlement headcounts. Government and education integration, institution-linked roles and consistent payroll-period semantics remain open.
- **User need:** People employed by government institutions, schools or households should be represented consistently in Settlement employment figures and wage totals, alongside enterprise workers. A government appointment, school teaching appointment or household staff assignment should not silently disappear from the settlement economy simply because it was created in another manager.
- **Current state:** `SettlementEmploymentQueries.getEmployment()` aggregates worker counts and wages from settlement enterprises only. It does not yet aggregate government position holders, school teachers or headmasters. Active household service relationships are now included in Settlement headcounts by resolving the employer's household location; servants already counted as enterprise workers or self-employed people are deduplicated. Household service wages are now explicitly annual G amounts and contribute to job-level payroll; person-level employment and average-wage counts remain deduplicated. Education records teacher and headmaster appointments, but neither appointment has individual wage/payroll fields; the flat operating-cost allowance of 15 per teacher is not a salary. Government position assignments have annual G salary calculations and a separate `paySalaryForAssignment` helper that credits one full annual salary amount as a one-time household transfer. Assignment itself does not invoke that helper. It is not a recurring payroll scheduler or payment ledger, repeated calls credit repeatedly, and salary override/calculation history is not payment history. The Government salary-budget view now labels requirements G/year and distinguishes requirements from disbursements. Government assignments still do not feed Settlement employment/payroll aggregation. Role definitions and character profession records contain salary metadata, but a profession is not proof of an active job or employer. Household staff-position assignments have no wage terms, and their automatically added profession is explicitly non-salaried. Character employment history already accepts the `self_employed` employment type, but previously required a fictitious employer and had no work-location field. The character employment model now permits employer-free self-employment with an explicit `workLocationId`; annual-income projections retain that location and integrity validation enforces it. Settlement now counts active self-employed records by workLocationId, includes them in private employment/headcount, and avoids double-counting people already on enterprise worker rosters. Self-employed earnings remain separate from employee wages. Settlement also counts active household service relationships by employer household location, with person-level deduplication against enterprise and self-employment records; household service wages are annual G amounts and now contribute to job-level payroll and household annual expenses. Character Manager → Skills → Employment now supports adding, ending and removing dated employment records, including self-employment without an employer. See [Job and Role Employment Audit](job-role-employment-audit-2026-12-29.md) for the domain-by-domain inventory. The previously confirmed enterprise wage aggregation defect is now fixed: Settlement consumes Industry's calculated `totalWages`, preserving per-worker wage overrides. A regression test covers mixed worker wages and verifies the aggregate and average.
- **Work:** Define a shared employment projection/aggregation contract across enterprises, government institutions, education institutions/schools, households, self-employed workers and other qualifying employers. Self-employment is represented by a dated Character employment-history record with `employmentType: self_employed`, no employer ID/name, and a required `workLocationId`; do not add a separate character boolean. Settlement now counts active self-employed people in private employment/headcounts even without an Enterprise and deduplicates against enterprise workers. Active household service relationships also contribute to private employment headcounts, deduplicated against enterprise and self-employment records; their annual G wage metadata contributes to job-level payroll while person-level headcounts and average-wage denominators remain deduplicated. Keep self-employed earnings separate from employee wages, and define whether/how those earnings contribute to a broader labour-income measure. Preserve Industry's per-worker wage overrides and use its calculated worker-level total rather than multiplying by the enterprise base wage. **Completed:** Settlement now consumes `enterprise.totalWages` from Industry summaries, with a compatibility fallback for summary providers that omit the field; a regression test covers mixed overrides. Define currency and pay-period semantics before annualising source wages: household service wage metadata and role salary settings still need a consistent employment/payroll contract. Government salary calculations are now explicitly annual G, but actual recurring disbursement and payroll-ledger semantics remain unresolved. For Government, distinguish filled positions, salary requirements, actual payments and recurring payroll periods. For teachers/headmasters, decide how institution-specific or role-based salary settings are configured; do not treat the flat teacher operating-cost allowance as an individual wage. Reuse each domain's canonical employment/assignment records rather than creating duplicate payroll records. Include active paid employment in wage totals and active employment in worker counts; support unpaid appointments/voluntary roles without inventing wages. Resolve employer location and ownership/category so Settlement can classify state, public and private employment consistently. Define treatment of people with multiple concurrent jobs: preserve job-level payroll totals while ensuring person-level employed headcounts are not accidentally double-counted. Specify how ended, suspended, transferred and backdated employment is handled.
- **Acceptance:** A government employee with an active paid appointment, a household servant with an active service relationship, a school teacher/headmaster with an explicitly paid appointment, and a self-employed person with an active work-location record all appear in the correct settlement's employment aggregates. Household service wages are annual G amounts and are included in payroll totals. Self-employment is counted once per person within a settlement and is not reported as employee wages. Self-employed people do not require an Enterprise or employer record, and their earnings are not silently labelled as employee wages. Enterprise worker-level wage overrides produce correct wage totals and averages. Household service employment is covered by tests for active, future, ended, out-of-settlement and duplicate-worker cases. Full CI for the household service wage and annual salary changes passed: 346/346 Node tests and the Chromium browser-storage regression (run 52636230288). Government salary semantics now have targeted regression coverage pending in this pass. Unpaid office-holders do not inflate wage totals. Transfers and terminations update the correct period and location; multiple jobs do not produce misleading person counts; enterprise worker counts remain correct and no employment is counted twice. Tests cover each source domain and combined settlement totals.
- **Boundary:** Settlement consumes a read-only aggregate; it does not own or mutate employment contracts. Each source domain remains responsible for its canonical employment record and payroll terms. This task covers settlement-wide employment statistics and wage aggregation, not the separate execution/disbursement of wages.

### ROLE-JOB-AUDIT-01 — Audit manager roles and appointments that function as jobs

- **Status:** Complete at source-inspection level. See [Job and Role Employment Audit](job-role-employment-audit-2026-12-29.md). Reopen only when a new manager introduces an employment/staff model or implementation reveals an uninspected source.
- **User need:** Identify every role, appointment, staff assignment or manager-managed position that is technically a job or ongoing work but is not currently represented as employment in Settlement. Avoid a situation where the economy reports only the jobs that happen to be stored in enterprise records.
- **Completed:** Reviewed Industry, Government, Household, Education, Religion, Role, Character employment history, Apprenticeship and Settlement source models. Classified enterprise workers, government positions, household service relationships, household staff positions, teachers/headmasters, clergy references, profession records and apprenticeships. Identified the enterprise per-worker wage override aggregation defect. The audit report records canonical ownership, pay semantics, Settlement coverage and implementation boundaries.
- **Acceptance:** Passed for source-level inventory and classification. Implementation and combined-total tests remain part of EMP-AGG-01; this audit does not claim that employment aggregation is complete.
- **Boundary:** This is an audit and classification task, not permission to treat every role as paid employment. Do not infer wages where none are defined, and do not convert purely social, honorary or leadership relationships into jobs without an explicit domain rule.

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

### UI-01 — Shared manager-shell CSS has duplicate owners

- **Status:** Complete. Shared workspace layout, mobile drawer positioning/open state, backdrop structure, reduced-motion behaviour and accessible `aria-expanded` synchronisation are centralised in the shared manager shell for standard `.app-layout` managers, the Government/Settlement/Location location-tree drawer, Family Tree and the generic sidebar template. Character, Culture, Education, Household, Religion and Role no longer own duplicate mobile drawer positioning/open-state rules. Page-specific workspace direction, backdrop shades, safe-area refinements and content sizing remain local. The two-row Character Manager shell remains an explicit variant. `common.css` remains a compatibility baseline for pages that do not load the manager shell.
- **Completed:** Finished the legacy-page and sidebar ownership inventory for active manager pages and templates. Residual local declarations are limited to genuine workspace direction, safe-area/content refinements and backdrop shade variables. Removed duplicated positioning, open-state, backdrop and reduced-motion rules.
- **Verification:** GitHub Actions run [52617500976](https://github.com/LadyBuu/Currents-V05/actions/runs/52617500976) passed both Node and Chromium browser-storage jobs. Browser coverage exercises drawer open/backdrop-close at 360px and 768px, verifies shared width/stacking geometry, and confirms drawers return to normal layout at 1024px. The manager-shell test also exercises theme switching and accessible expanded-state synchronisation.
- **Acceptance:** Passed. Each shared shell component has one canonical owner; manager-specific variations are explicit; shared drawers open/close correctly; reduced-motion settings are respected; responsive geometry is verified. Full screenshot comparison across every named theme remains part of the broader CSS visual audit, not an open UI-01 ownership blocker.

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

### DATA-02 — Government department has a missing location reference

- **Status:** Cannot repair safely without the affected world export.
- **Reported reference:** Department `govdept_1793726612099_zrwc3r9h` references missing location `place_1793720585683_27cg89lg`.
- **Work:** Inspect the actual exported world, determine whether the location was deleted or its ID changed, repair the record consistently, and retain an integrity check to prevent recurrence.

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


## Character and settlement UI fixes

- **Completed:** Character Location move editing now reads the canonical chronological records through CharacterQueries.getMoveHistory, matching the index contract used by the tab.
- **Completed:** Character Manager sidebar filter toggle, location/gender/role/status selects and checkbox now have dedicated theme-aware styling and responsive layout.
- **Completed:** Settlement Manager has a Residents tab listing living characters currently located in the selected settlement subtree, with name/location/gender search and a sub-location filter. Residency is based on resolved current location, not household membership or employment.
