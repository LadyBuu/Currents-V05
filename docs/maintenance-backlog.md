# Maintenance Backlog

**Last reconciled:** 2026-12-30 (whole economic system audit and annual-processing architecture review)  
**Source of truth:** [Repository Audit and Remediation Plan](repository-audit-action-plan.md)  
**Whole-app manual configuration audit:** [Manual Configuration and Feature-Gap Audit](manual-configuration-audit-2026-12-29.md)  
**Architecture and risk context:** [Overall Systems Audit](overall-systems-audit.md)

This is the active backlog only. Completed work is removed from active sections; implementation history belongs in audit reports, subsystem guides and GitHub commits. Task IDs are unique and never reused.

## P1 — Immediate core workflows

### CHAR-01 — Complete Character Manager workflow verification

- **Status:** Complete. All in-scope Node and Chromium regression tests pass.
- **Fixed:** Stale character cache; Delete/Kill paths; role/rank hydration; Government office release on death/deletion; Culture Characters filter state; modal submit-validation handling; surname-history current-name restoration; employment end-date formatting; biological-sibling modal routing; movement edit destination options; Family action selected-character context; malformed nested foster/guardian picker rows; foster/guardian edit and end actions in both family directions.
- **Verified:** All eight tabs and baseline rendered actions; topbar and sidebar workflows; character create/death/delete/restore; identity and history actions; movement editing and deletion cancellation; biological/foster/ward/foster-parent/guardian/adoptive family workflows; bidirectional foster metadata editing; adoption metadata editing; romance, friendship, affair and breakup lifecycles; skills, apprenticeships and employment; Economy accounts, payments, assets and recurring schedules; Culture mortality integration; valid world export/import and invalid-payload rejection; keyboard navigation and narrow-screen overflow.
- **Regression results:** Node **366/366 passed**. Chromium **84 passed, 0 failed, 1 skipped**. The only skipped test is Story Organiser export/import, deferred to INTEROP-01 and outside CHAR-01.
- **Coverage matrix:** [Character Manager button and workflow audit](character-manager-button-audit-2026-12-30.md).
- **Acceptance:** Met. No outstanding CHAR-01 blocker remains. Broader unusual metadata combinations and exhaustive reload-persistence sweeps are separate future work, not blockers to this task.
### EDU-01 — Graduation transaction boundary

- **Status:** Complete. Graduation is now a cross-domain transaction with explicit persistence ownership and rollback reporting.
- **Implemented:** Institution and character snapshots; staged Education, Character and Role notifications; atomic curriculum proficiency batch writes; transactional role grant, character graduation/history, literacy, institution history and reputation side effects. Required side-effect or save failures trigger rollback. Manual graduation saves once; annual auto-graduation delegates the save to the annual pipeline.
- **Verified:** Successful graduation; role-grant failure; curriculum batch failure; Education history failure; reputation failure; persistence failure; deferred notifications; and annual pipeline save ownership. Rollback failures are reported honestly rather than presented as successful.
- **Regression results:** Node **375/375 passed**. Chromium **84 passed, 0 failed, 1 skipped**. The skipped test is Story Organiser export/import, deferred to INTEROP-01.
- **Audit:** [EDU-01 Graduation Transaction Boundary Audit](education-graduation-transaction-audit-2026-12-30.md).
- **Acceptance:** Met. EDU-02 remains open for the broader annual Education pipeline transaction.

### EDU-02 — Annual Education pipeline transaction

- **Status:** Complete. The annual workflow now uses explicit durable stages with truthful partial-completion reporting rather than pretending the entire year is one global transaction.
- **Implemented:** Per-student learning transactions; atomic household tuition debit plus institution payment record; EDU-01 auto-graduation transactions; per-settlement budget transactions; public funding and private school profit persistence with compensating money movements; explicit final flush and persistence blocking when rollback cannot be confirmed.
- **Failure handling:** Failed withdrawals are reported. Tuition, budget and finance results preserve transaction, rollback and compensation details. Unresolved compensation blocks the final annual flush. persist:false is propagated to Education-owned stages and skips school-finance stages whose Household/Settlement commands own durable commits.
- **Verified:** Tuition idempotency, tuition rollback and persistence failure, staged notifications, budget rollback and persistence failure, public/private finance compensation, unresolved finance compensation propagation, and annual pipeline persistence ownership.
- **Regression results:** Node **387/387 passed**. Chromium **84 passed, 0 failed, 1 skipped**. The only skipped test is Story Organiser export/import, deferred to INTEROP-01. GitHub Pages build and deployment passed.
- **Audit:** [EDU-02 Annual Education Pipeline Transaction Audit](education-annual-pipeline-transaction-audit-2026-12-30.md).
- **Acceptance:** Met. EDU-03 remains the next Education backlog item.

## P2 — Annual processing and economy decisions

### ANNUAL-01 — Historical snapshots and repeatable year processing

- **Status:** Architecture baseline committed; first historical character-state helper and regression tests implemented. CI verification pending.
- **Product semantics:** The selected world year is an editable historical context, not a one-way clock. Moving backwards is for bookkeeping and historical correction; it does not erase later events. A character who dies in 1920 is alive in 1919 and deceased in 1920/1921. Returning to 1919 must resolve them as alive again without rewriting or deleting the 1920 death record. Financial transactions and other outcomes belong to their effective year.
- **Architecture:** Separate dated source facts, resolved historical state and year-specific derived outcomes. Selecting a year must not reverse payments, trigger mortality, or mutate canonical records. Recalculating a year must be repeatable and reconcile its derived outcomes without duplicating transactions or corrupting other years.
- **Initial findings:** `js/core/time.js` has explicit-year age helpers, but `calculateAge` and `getAgeAtEvent` still accept/read a permanent `isDeceased` flag. `js/character/character-lifecycle.js` delegates death to permanent mutation and cross-domain cleanup handlers, which cannot reliably restore earlier relationship/appointment state. Settlement annual processing mutates current wealth/debt and appends annual history rather than resolving balances from year-specific outcomes. Existing employment, residence, relationship and settlement feature histories provide partial precedents but not a universal contract.
- **Implementation sequence:** (1) inventory all mortality and age callers; (2) **implemented:** add a pure explicit-year character-state resolver and regression tests; (3) make death consequences dated/derived rather than irreversible cleanup; (4) audit and migrate employment, residence, relationship, education and institutional assignments; (5) introduce year-specific, idempotent outcome reconciliation for financial stages; (6) replace the annual UI with selected-year review/recalculation; (7) remove obsolete year locks and orchestration only after callers migrate.
- **Important boundary:** Do not implement the whole architecture in one rewrite. The first code change is limited to the pure character historical-state contract and tests. Do not invent dates for legacy records with missing dates. Do not introduce a universal double-entry ledger as a prerequisite.
- **Acceptance:** Selecting 1919 → 1921 → 1919 → 1921 resolves the same character alive/deceased correctly without mutating their canonical death record; later events do not leak into earlier state; repeated unchanged-year calculations do not duplicate outcomes; historical edits affect the intended year only; retries after partial failure are safe; legacy records have explicit compatibility behaviour.
- **Implementation:** `getCharacterLifeStateAtYear(character, year)` added to `js/core/time.js`. It resolves not-yet-born/alive/deceased state from birth/death years, treats a valid deathYear as authoritative over the legacy boolean, does not mutate input, and reports undated legacy-deceased records without inventing a date. Added `tests/historical-character-state.test.js` for 1919 → 1921 → 1919 → 1921, nonexistence before birth, legacy undated death and invalid chronology.
- **Audit:** [Historical Snapshot and Reprocessing Architecture](historical-snapshot-and-reprocessing-architecture-2026-12-30.md); [Annual Processing Workflow Audit](annual-processing-workflow-audit-2026-12-30.md); [Historical Character Mortality and Age Caller Audit](historical-character-mortality-and-age-audit-2026-12-30.md).
- **Verified caller defects:** Annual processing receives a selected year but calculates age without passing it, then calls mortality for one year ahead without an explicit startYear. It also filters candidates by the permanent isDeceased flag. Lifecycle age/group helpers use currentYear and permanent isDeceased rather than selected-year state. Mortality commits permanent death mutations and cross-domain cleanup; its loop also triggers settlement annual processing. These paths must be separated before historical-year recalculation is safe.
- **Next implementation boundary:** Complete the repository-wide age/mortality caller inventory and map the character UI projection path. Then add explicit-year, read-only age/state APIs and migrate consumers with regression tests. Do not change annual mortality into an automatic historical recalculation or make death consequences destructive.

### ECON-FLOW-01 — Define visible economy outcomes and annual money movement

- **Status:** Active design and correctness work. The whole-system audit has confirmed that Settlement finances are currently projections rather than a reconciled treasury close; core policy and source-of-truth decisions are required before implementation.
- **User need:** The economy should visibly explain whether households become richer or poorer over time, whether enterprises retain or distribute profits, whether taxes are actually collected, and whether settlement treasuries gain or lose money.
- **Completed discovery:** [Cross-domain Economy and Money-Flow Audit](cross-domain-economy-money-flow-audit-2026-12-30.md) and [Whole Economic System Audit](whole-economic-system-audit-2026-12-30.md) map the current flows, confirmed gaps and recommended lightweight model.
- **Design direction:** Start with the information users need to see and the outcomes the simulation should produce. Define household wealth progression, enterprise retained profit/owner income, tax assessment versus collection, settlement receipts and spending, and annual reporting. Choose the simplest model that makes those outcomes consistent and understandable.
- **Explicitly not required at this stage:** A universal double-entry accounting platform, a bank-style account hierarchy, or a complex transaction framework. The [Canonical Money-Flow and Annual Ledger Design](canonical-money-flow-and-annual-ledger-design-2026-12-30.md) is exploratory reference material only, not an approved architecture or implementation prerequisite.
- **Next work:** Resolve the P1 items in the whole-system audit: mutually exclusive state/public enterprise classification; one resident-tax assessment and collection path; public-enterprise net remittance policy; explicit-year propagation to household processing; payroll/household income de-duplication; salary and recurring-transfer retry safety. Then specify and implement the simple Settlement annual treasury close using actual receipts and paid expenses. Public enterprise contribution must be net of enterprise expenses/payroll; private enterprise tax must be based on profit; resident tax must be collected once; budgets and forecasts must not be treated as cash. Keep the design lightweight: no universal double-entry ledger.
- **Acceptance:** Public enterprise net contributions, private enterprise tax, resident tax, recurring public expenses and other actual payments reconcile to Settlement closing wealth. Enterprise, household and settlement balances remain separately owned. Wages and taxes are not duplicated. Forecasts and allocations remain distinct from cash. The same year can be corrected/reprocessed safely without duplicating transfers. The implementation remains a rough, explainable simulation, not a full accounting platform.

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

## P2 — Domain modelling and historical correctness

### EDU-03 — Mandatory multi-award degree pathways

- **Status:** Implemented; browser verification pending. Node CI reports 394 passed and one unrelated pre-existing ANNUAL-01 UI text assertion failure.
- **Implemented:** Degree programmes support ordered award stages with programme year, qualification level and title. The editor accepts earlier mandatory awards while retaining the existing final-award fields. Duplicate stage years and invalid stage years are rejected.
- **Progression:** The annual Education pipeline records a stage once the student reaches its programme year and has earned the required non-optional credits through that stage. Later-entry students are not granted earlier exit awards retroactively. Award history is stored on the character education record and exposed in student/graduate projections.
- **Compatibility:** Existing single-award degree records remain valid and are treated as a single terminal award at the programme duration; no destructive migration is required.
- **Audit:** [EDU-03 Multi-Award Degree Pathways Audit](education-multi-award-degree-pathways-audit-2026-12-30.md).
- **Acceptance:** Pending passing CI and targeted annual progression verification.

### DISASTER-01 — Backdated disaster effects use incomplete historical state

- **Status:** Implementation complete; browser regression verification is running. Keep open until the targeted browser cases pass.
- **Implemented:** Historical survivor checks now include later dated employment and relationship records as well as later moves and biological children. Structural damage filters institutions, enterprises and residences by their founding/built year. Settlement features now record build/removal/demolition years in `featureHistory`, and disaster demolition uses the disaster year rather than the current world year.
- **Historical-data rule:** For backdated disasters, entities without a reliable creation date are excluded rather than assumed to have existed. Current-year disasters remain compatible with legacy records whose creation date is missing. Legacy settlement features created before `featureHistory` existed cannot be dated retrospectively and are therefore excluded from backdated damage.
- **Regression coverage:** Browser tests cover later employment and relationship records, and future-created residences, schools, enterprises and settlement features. The Node suite is 391/392; its only failure is the unrelated ANNUAL-01 stale UI text assertion.
- **Audit:** [DISASTER-01 Historical Disaster Correctness Audit](disaster-historical-correctness-audit-2026-12-30.md).
- **Acceptance:** Pending targeted browser regression results.

### DATA-01 — Legacy/imported-world integrity fixtures and EventLog retention

- **Status:** Implemented; automated verification pending.
- **Implemented:** Added clean minimal legacy, partially missing imported-world, and malformed legacy fixtures against the production read-only integrity report. Coverage checks omitted optional collections, dangling live references across Household/Education/Industry, historical EventLog subject provenance, malformed record/container shapes, stable issue identities and no mutation of imported payloads.
- **EventLog decision:** The 5,000-entry cap is accepted as a bounded recent-history feed, not a lifetime archive. New events evict the oldest entries first. Full-world JSON exports include only retained entries; evicted entries are not recoverable. No automatic archival is currently provided.
- **Tests:** Added boundary tests for oldest-first eviction at 5,001 entries, no trimming below the cap, and malformed legacy EventLog container recovery.
- **Audit:** [DATA-01 Legacy/Imported-World Integrity and EventLog Retention Audit](data-01-legacy-import-integrity-audit-2026-12-30.md). [EventLog Retention Policy](event-log-retention-policy.md).
- **Acceptance:** Representative fixtures and retention policy are implemented. Keep open until Node, Chromium and Pages CI pass. Exhaustive compatibility across every historic export revision is explicitly outside this task's representative-fixture acceptance boundary.

## P2 — Integration and maintainability

### INTEROP-01 — Verify Story/Currents real-data round trip

- **Status:** Both directional import/export actions and persistent source references are implemented; real-data browser verification remains open.
- **Work:** Test Story → Currents, Currents → Story and a repeat round trip with a disposable dataset. Cover duplicate and renamed names, missing dates, multiple/ended parent links, unsupported fields and unrelated data preservation.
- **Acceptance:** No duplicate characters or family links; source IDs resolve renamed characters; unrelated records remain unchanged; unsupported/lossy fields are reported. Do not claim lossless interoperability before the matrix passes.
- **Reference:** [Cross-app interoperability plan](cross-app-interoperability-plan.md).

## P2 — Economic consistency and currency

### ECON-01 — Annual monetary semantics, Settlement cost audit and G currency standard

- **Status:** G currency standardisation implemented and regression-verified; Industry unnamed payroll is now included in enterprise summaries with regression coverage. Annual salary semantics and configurable operating-cost work remain open.
- **Decision:** All salaries and wages are annual amounts. All currencies are standardised to `G`. Recurring transfer schedules may still be weekly/monthly/annual because that describes transfer dates, not salary units. Specialised calculations such as Government position salary formulas remain in place, but their output is annual.
- **Confirmed findings:** New Character employment records now store annual G salary values without frequency metadata; existing frequency-bearing records retain legacy annualisation compatibility; recurring payments default to EUR and permit arbitrary ISO-style currency codes; Settlement feature definitions hardcode one-off construction costs and annual maintenance amounts; Settlement income calculations embed population and trade coefficients; Education has institution-type public funding allowances and private-school expenses of 15 per teacher, 2 per student for maintenance and 1 per student for specialised schools (not salaries); Industry's enterprise summary previously omitted `otherPayroll` from total wages, now fixed and regression-tested.
- **Work:** **Completed:** Shared G-only currency utility; G defaults and validation for Character accounts and employment, recurring transfers, wealth assets and Industry valuations; fixed/read-only currency controls; G display across Character, Economy, Industry, Household, Education, Government, Settlement and Role surfaces; schema v7 migration and storage-normalizer canonicalisation for stored currency-bearing records, including legacy envelope-less imports. Migration preserves all numeric amounts and stores the former code in `legacyCurrency`, with no invented exchange rate. Node regression CI passed 332/332 tests ([run 52627731471](https://github.com/LadyBuu/Currents-V05/actions/runs/52627731471)); Chromium browser-storage CI passed after the fixed-G UI test was updated ([run 52627586871](https://github.com/LadyBuu/Currents-V05/actions/runs/52627586871)). **Completed in part:** Character Skills now records annual G salary directly, without frequency/hour inputs; existing frequency-bearing employment records remain compatible and display annualised values. Extend the annual contract to all remaining salary sources and decide/document any legacy migration before changing stored historical values. Audit Settlement across all tabs and calculations for hardcoded monetary amounts and coefficients, including construction, feature maintenance, taxes, tariffs, budgets, debt, actual spending, government salaries, prosperity and crime-related financial effects. Trace Education's teacher allowance and other institutional operating expenses to source calculations. Classify each numeric value as user-entered contract/transaction, one-off price, recurring operating expense, economic coefficient or non-monetary constant. Replace universal hardcoded operating expenses with configurable/scalable formulas where appropriate, potentially percentage-based, with an explicit base and zero/missing-base behaviour. Do not mechanically convert legitimate user-entered amounts or all coefficients into percentages. Preserve specialised Government salary formulas and document their annual output. **Completed:** Reconciled Industry payroll summaries so `otherPayroll` contributes to total annual wages and annual profit; invalid negative/non-finite values are rejected, with regression tests. Continue the remaining Industry expense-unit review.
- **Acceptance:** Every monetary field has a documented unit and currency; all salary/wage amounts are annual G; all supported currency values/defaults/formatters use G; legacy records are migrated safely with their previous code retained and amounts unchanged; recurring expenses have explicit periods and scalable/configurable rules; Settlement monetary assumptions are centralised or user-configurable with documented rationale; Education has no universal arbitrary per-teacher operating expense; Industry payroll/expense totals are consistent. Regression tests cover migration, calculations, validation, UI display and cross-manager aggregation. Full Node and Chromium CI passes.
- **References:** [Economic Values, Settlement Costs and Currency Audit](economic-values-settlement-currency-audit-2026-12-29.md); [Whole Economic System Audit](whole-economic-system-audit-2026-12-30.md).

## Backlog rules

1. Keep only active, unresolved or decision-required work in this file. Remove completed items instead of retaining them as clutter.
2. Record completed implementation and verification in the relevant audit or subsystem guide when useful.
3. Distinguish source inspection, Node tests, Chromium tests and real-world data verification.
4. Do not close a task because a file, function, tab ID or renderer exists. Verify the actual user workflow.
5. Update the [Manual Configuration and Feature-Gap Audit](manual-configuration-audit-2026-12-29.md) when a missing editor is implemented or a new one is found.

