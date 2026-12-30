# Historical Snapshot Architecture: Repository-Wide Audit

**Date:** 2026-12-30  
**Parent task:** ANNUAL-01 — Historical snapshots and repeatable year processing  
**Status:** Audit complete for the year-selection, annual orchestration, character lifecycle and the major connected historical domains inspected below. This document records current behaviour and migration requirements; it does not claim that the architecture has already been migrated.

## Executive finding

The repository has useful dated records, explicit-year calculation APIs and domain histories, but it does not yet have a consistent historical snapshot contract.

The current selected year is a global context value. Many modules still read the permanent current-state fields of characters, relationships, assignments or balances. Other modules contain partial temporal projections, but those projections use different rules and do not consistently resolve the same source facts.

The annual processor is not simply a year selector. It is a multi-domain mutation coordinator with a durable one-attempt-per-year lock. Some stages calculate an explicit year, some silently fall back to the global current year, some mutate balances, and some advance learning or lifecycle state. A single year-level lock cannot safely represent all those different operations.

**Conclusion:** The application should move towards a year-addressable read model plus independently reconciled, year-specific outcomes. Selecting a year must be read-only. Explicit user actions may create dated source facts or recalculate derived outcomes for that year. Later records remain intact when viewing an earlier year.

## 1. Selected-year ownership and navigation

### Current implementation

- `js/core/time.js` owns `getCurrentYear()`, reading `masterData.data.currentYear`.
- `DataManager.html` is the identified UI writer for the selected year. Its Set Year handler directly assigns `masterData.data.currentYear = val`, marks data dirty and saves through the normal dirty-data path.
- `js/core/state.js` exposes the deprecated `householdCurrentYear` as a read-only alias of `getCurrentYear()`.
- `AnnualProcessing.html` is a separate operation. It processes an explicitly selected year and does not change `masterData.data.currentYear`.

### Finding

Changing the selected year is currently a simple global assignment, but consumers do not consistently treat it as a read-context change. Some consumers recalculate from the selected year; others read persistent current flags or current arrays. There is no single year-context object passed through page/view-model/query boundaries, and no global guarantee that year selection itself is read-only beyond the setter's direct behaviour.

### Required direction

Keep one canonical selected-year field for navigation. Introduce explicit-year query/projection APIs and make views consume them. Do not trigger mortality, annual finance, succession, cleanup or other mutations from the year setter. Any selected-year change should refresh dependent views, not process the world.

## 2. Character existence, mortality and age

### Current implementation

- `getCharacterLifeStateAtYear(character, year)` is now available in `js/core/time.js`. It is pure and derives not-yet-born/alive/deceased from birth and death years, with a compatibility outcome for undated legacy-deceased records.
- `CharacterState` stores and projects canonical `isDeceased` and `deathYear`; its living/deceased indexes are based on the permanent boolean.
- `CharacterQueries` calculates age using the projected `isDeceased` flag and current year. Its living filters use `isDeceased`, not the requested year.
- `CharacterLifecycle` age classification (`_ageOfProjection`, `getLifeStage`, `getAgeGroup`, `isElderly`, `groupCharactersByAgeGroup`) uses the global current year and/or permanent deceased flag.
- `CharacterViewModels` calculates age and deceased markers from current character summary state. Friendship/romance enrichment and orphan checks also use current death flags.
- `MortalityQueries.isLiving/isDeceased` are current-state queries. Death information is exposed only for records whose boolean is true.
- `getAgeAtEvent` uses the permanent deceased flag when deciding whether to cap an event age at death.
- `CharacterCommands.markDeceased` changes the canonical character record. `restoreLiving` clears the death fields, and its own documentation correctly notes that it cannot restore relationships, offices, ranks or succession side effects.
- `CharacterLifecycle.advanceMortality` gets candidates from the permanent living index, commits deaths through `markDeceased`, dispatches cross-domain effects and also runs settlement annual processing once per simulated year.

### Confirmed annual-processing defect

`AnnualProcessing._processCharacterAging(year)` filters candidates using `character.isDeceased`, calls `calculateAge` without the supplied year, and calls `applyAgingMortality(character, 1)` without `startYear`. The latter defaults to the current world year and evaluates the following year. Therefore the selected annual-processing year is not reliably the year used for age or mortality.

### Required direction

- Use the pure year resolver for all historical life-state decisions.
- Add explicit-year age and age-group projection APIs.
- Keep permanent legacy fields only as compatibility/current-state summaries while the migration is in progress.
- Separate a read-only mortality preview from an explicit mortality simulation/commit action.
- Record death as a dated source fact. Do not roll random mortality merely because a year is selected or a view is refreshed.
- Define deterministic simulation/retry identity so recalculating the same year cannot generate a different death.
- Do not use the permanent living index to build a historical-year candidate list.

## 3. Death consequences across domains

Death currently has a central dispatcher, but the handlers do not share one temporal model.

| Domain | Current behaviour | Historical issue |
|---|---|---|
| Family | `FamilyCommands.handleCharacterDeath` intentionally preserves parentage/adoption edges. | This is the correct broad principle: kinship is not deleted by death. Family projections still need year-aware character status and membership context. |
| Romance, friendship, rivalry, enmity | `RelationshipIntegrations.handleCharacterDeath` ends active records at deathYear; committed romance can become widowed. | Records retain endYear, which is a useful dated fact, but the handler mutates the active/current relationship set. Earlier-year projections must ignore later end dates. |
| Professional relationships and apprenticeships | Death handler ends employment, mastership, guild and apprenticeship records with deathYear. | Dated intervals exist, but active/current query APIs and some processing loops are not consistently selected-year aware. |
| Ranks | `RankIssues.handleCharacterDeath` delegates to `RankCommands.deprecateRanksOnDeath`. | Rank deprecation/renumbering mutates canonical assignment state. Need dated rank status and year-aware rank resolution, not a permanent deprecation side effect. |
| Government offices | `GovernmentOfficeRelease` writes endYear and endReason='death' to open assignments. | The end date is useful, but `GovernmentQueries._isActiveAssignment` currently means only “no endYear”, so it cannot answer historical activity for an explicit year. |
| Location leadership | `LocationCommands.handleCharacterDeath` ends leader assignments and clears `place.leaderId`. | The assignment has a dated end, but clearing the current pointer destroys the fast-path representation of earlier leadership. Resolve leader from dated assignments for historical reads. |
| Registered handlers | Lifecycle handlers run after the character record has been changed. Partial failures are reported and can be retried. | Retry safety is valuable, but handlers are not an atomic historical projection. Re-running or restoring a character does not reverse their committed effects. |

### Required direction

Preserve the useful dated end-year records. Change queries and view models to interpret them as intervals. Stop treating death as a reason to erase historical/current pointers that can instead be resolved from dated assignments. Keep hard deletion separate from death; hard deletion may legitimately remove references, while death must preserve history.

## 4. Relationships and social state

### Current implementation

Relationship records commonly carry `startYear` and `endYear`, and relationship commands validate chronological order. This is a strong foundation. However, the current/former relationship query split and the view models are oriented around stored status/current lists. Enrichment uses the current year for open-ended duration and permanent deceased flags for partner status.

Death integration ends active romance, friendship, rivalry, enmity and professional relationships. The dated end year is preserved, but a later death can affect a current-status list that is then reused by earlier-year views.

Annual relationship lifecycle processing in `RelationshipIntegrations` accepts an explicit year for affair discovery and jealousy processing, but filters candidates with the permanent `isDeceased` flag. This means a character deceased in a later year can be excluded from earlier-year processing.

### Required direction

Provide `getRelationshipsForCharacterAtYear`-style queries that resolve interval inclusion using `startYear <= year` and `endYear >= year` (subject to the project's inclusive-year convention). Derive participant life state at the same year. Do not make an active/current bucket the source of historical truth. Audit each relationship subtype for missing dates and status-only transitions.

## 5. Family and household membership

### Family

Family edges are intentionally retained on death, which avoids erasing parentage. Family status helpers accept a caller-supplied living predicate, so the query layer can be made year-aware without rewriting kinship storage. Existing family view models currently pass a predicate based on permanent `isDeceased`, so orphan and living-parent conclusions are current-state conclusions.

### Household membership

Household membership has partial temporal support:
- Household members carry `joinedYear`.
- Character-owned `householdHistory` records joined/left intervals.
- `getHouseholdMembers` filters out members whose joinedYear is after the reference year, but reports current `isDeceased` and calculates age using current death flags.
- `getHouseholdSnapshot` derives alive-at-snapshot more carefully from birth/death years and derives membership end from household history.
- The snapshot still iterates the household's current `members` array, so a member removed from that array can be absent from an earlier snapshot even if history exists. Former-member history is exposed separately, not merged into the snapshot.
- Household status calculation counts current living/deceased flags without a reference year.
- Household wealth snapshotting uses the current wealth except for a terminal closure snapshot at the exact closure year. It is not a general year-by-year balance resolver.

### Required direction

Use one membership interval resolver for active and former members, not two partial paths. Resolve member life state and age at the same reference year. Household status must accept referenceYear. Wealth requires a separate year-specific outcome/balance model; it cannot be inferred from member history.

## 6. Employment, payroll and income

### Current implementation

- Character employment history supports dated records and salary calculations for an explicit year.
- `EmploymentHistory.calculateAnnualIncome` prorates salary by overlap between employment dates and the requested year.
- Household annual income requests household members at a reference year, but its deceased-member handling still depends on the projected current `isDeceased` flag.
- Annual salary processing filters all characters by permanent `isDeceased`, even though it receives a selected year.
- Salary receipt writes household wealth/history. The annual coordinator's year-level lock is currently relied upon to prevent repeated annual salary payments.
- Government salary processing is a separate annual stage and may overlap with character profession salary processing unless payment ownership and recipient classification are made explicit.
- Household annual economy is called without forwarding the explicit year in `_processAllHouseholdEconomy`, despite the orchestrator receiving it. Its internal fallback can therefore use the global selected year rather than the year being processed.

### Required direction

Employment eligibility must be evaluated using employment interval and character life state at the requested year. Payroll needs stable per-payment identities and explicit payer/payee ownership. Household income reporting must not re-credit salary already paid by a payroll stage. The household annual orchestrator must receive the explicit year. Death in year Y should not erase employment in Y-1; same-year payment rules need an explicit policy.

## 7. Education and apprenticeships

### Current implementation

- Education annual progression receives an explicit year and uses `lastAnnualProcessedYear` to prevent duplicate advancement.
- Student eligibility checks use permanent `student.isDeceased`, not life state at the selected year.
- A per-student annual processed marker prevents reprocessing a year, but this is a one-way marker rather than reconciliation. Editing a prior year's enrollment or curriculum cannot safely recompute the affected year and subsequent derived progression.
- Tuition and school finance stages have transaction boundaries and some idempotency protections. The annual pipeline also has a separate legacy tuition path, so ownership and duplicate charging risk must remain explicitly tested.
- Apprenticeship progression is an annual mutation stage and needs dated lifecycle eligibility plus a correction/reconciliation policy.

### Required direction

Treat enrollment, graduation, awards and skill gains as dated source/outcome records. Historical eligibility uses the selected year and death state at that year. Replace a monotonic last-processed-year guard with per-student/per-year operation identity and a defined correction strategy. Keep tuition payment identity separate from student progression identity.

## 8. Residence, location and movement

### Current implementation

- Residence records have several history arrays: general history, name, association, vacancy, damage, ownership, rental and related occupancy history.
- Residence history writers accept explicit years, which is useful for multi-year operations.
- Location movement records are dated and `World.getCurrentPlace` can resolve a character's location from movement history.
- Location leadership assignments have start/end years, but death cleanup also clears a current leader pointer.
- Some population/location groupings exclude deceased characters using the permanent flag.
- Residence and location queries are not consistently exposed as a single `atYear` snapshot contract; some read current ownership/occupancy fields while others inspect history.

### Required direction

Audit each residence and location read path for a consistent interval resolver. Ownership, tenancy, occupancy, vacancy, damage, association, movement and leadership should be resolved from dated records. A current convenience pointer may remain as a cache, but it must never be the historical source of truth.

## 9. Government, ranks and institutional assignments

Government assignment records carry start/end years, but several query helpers treat only null endYear as active and do not accept a reference year. Assignment analytics use currentYear as their reference. Government and rank candidate filters use permanent death flags. Rank assignments have status/deprecation fields that can be changed by death handling.

### Required direction

Introduce explicit-year assignment resolution for government posts, rank holders, settlement offices and institutional roles. Distinguish a current convenience flag from interval validity. A person who dies in year Y remains eligible for an appointment in Y-1. Appointment changes must close/open intervals rather than overwrite prior records.

## 10. Annual processing and outcome reconciliation

### Current pipeline

`processFullAnnualUpdate(year, options)` runs a broad sequence including:
1. character aging/mortality;
2. character salary payments;
3. private-school tuition;
4. Education learning/readiness/graduation;
5. apprenticeship skill progression;
6. Education public/private finance;
7. government salaries;
8. household taxes;
9. Industry annual processing;
10. household annual economy;
11. residence vacancy processing;
12. Settlement annual finance.

The exact stage list is controlled by options. The processor writes an `annualProcessingRuns` record with status started before execution and rejects any later attempt for the same year. This lock is durable and correctly protects a non-transactional pipeline from blind duplicate execution, but it also prevents safe correction/recalculation even when a user has changed source records. Removing it before per-stage idempotency exists would be unsafe.

### Confirmed correctness and architecture issues

- Character aging/mortality uses the wrong year as described in section 2.
- Salary and tuition stages skip anyone currently marked deceased, even if they were alive in the target year.
- Household annual economy does not receive the selected year at its coordinator call site.
- The annual workflow mixes source progression, financial payments, derived profit/funding and residence maintenance under one lock.
- Stages have inconsistent persistence/rollback and retry contracts. Education has stronger per-operation transactions; other stages depend on the global lock or their own partial history checks.
- Settlement annual processing mutates current wealth/debt and appends `annualHistory`. It refuses to process a year already present. It is not a resolver that reconstructs a selected year's balance from opening state and transactions.
- Mortality's multi-year simulation separately calls Settlement annual processing, creating a second orchestration path for settlement outcomes.
- The preview is intentionally descriptive, not a dry run, because legacy stages do not consistently honour dry-run semantics. The UI therefore cannot guarantee a complete mutation-free preview.

### Required direction

Replace the monolithic operation with explicit stage commands that accept year and scope, produce previewable plans, and reconcile stable year/operation identities. A year is not globally “processed once”; individual outcomes have their own identity, source references, status and retry/compensation rules. Recalculation updates the selected year's derived outcomes and leaves other years intact.

## 11. Financial state and historical balances

The wider economy audit already documents the current money-flow gaps. For historical snapshots, the key issue is that household, enterprise and settlement wealth are often mutated as current balances while annual history records are appended alongside them. An annual history row does not by itself make a balance reproducible at every earlier year.

### Required direction

Use a lightweight per-owner/per-year outcome record rather than a universal double-entry accounting platform. At minimum, store or derive opening balance, identified receipts, identified payments/expenses, adjustments, closing balance and source references. Reprocessing a year must reconcile that year's outcome set, not replay all transfers blindly. Preserve ownership boundaries between household, enterprise and settlement. Historical balance reads must not use the current balance except where no historical data exists, in which case return an explicit unknown/legacy state rather than inventing a number.

## 12. Timeline and event facts

Timeline collection builds facts from birth, death, movement, relationships, appointments, adoption, surrogacy, disasters and other histories. The death collector currently requires both `isDeceased` and `deathYear`, even though deathYear is the dated fact needed to place the event. Timeline collection should not hide a valid dated death because a legacy current-state flag is inconsistent.

Timeline is an event-fact view, not a historical-state resolver. It should show recorded facts independently; selected-year views should filter facts by date and derive entity state separately. The Events query layer also has current-state filters for deceased characters and should gain explicit-year variants where the query is intended to describe a historical population.

## 13. Testing gaps

The new historical character tests validate the pure helper only. Existing annual-processing tests verify the durable lock, failure to save the lock, page wiring and inclusion of Industry/Settlement stages. They do not assert that every stage uses the selected year or that changing the selected year is mutation-free.

Missing high-value coverage:
- end-to-end selected-year navigation 1919 → 1921 → 1919 → 1921;
- character list/detail, family, relationship, household, residence, location, government, rank and education projections at each year;
- annual stage year propagation and explicit-year enforcement;
- salary, tax, tuition, recurring transfer, household, enterprise and settlement balance reconciliation;
- edits to prior-year source records and safe recomputation;
- retry after partial success without duplicated outcomes;
- timeline fact visibility independent of current flags;
- same-year death/payroll/tuition eligibility policy;
- legacy records with absent or contradictory dates.

## 14. Recommended migration sequence

1. **Temporal primitives:** Add shared interval and life-state resolvers with explicit-year APIs and compatibility behaviour. Keep them pure.
2. **Character read model:** Migrate character queries, list/detail view models, age groups, event-age helpers and population selectors.
3. **Dated death consequences:** Migrate relationships, government posts, ranks, location leadership and family-derived status. Preserve existing dates and histories; do not infer missing dates.
4. **Household and employment:** Unify membership intervals and explicit-year employment/payroll eligibility. Forward year through all orchestration calls.
5. **Education and apprenticeships:** Replace permanent death checks and one-way annual markers with year-aware eligibility and operation identities.
6. **Residence/location:** Migrate ownership, occupancy, vacancy, movement and leadership to interval-based projections.
7. **Finance reconciliation:** Introduce per-owner/per-year outcome identities and balance reconstruction; migrate salaries, taxes, tuition, recurring transfers, industry and settlement.
8. **Annual UI/coordinator:** Replace the global year lock with stage-level preview, reconciliation and retry reporting. Keep a coordinator only as a convenience for explicit multi-stage recalculation.
9. **Remove obsolete mechanisms:** Retire permanent annual locks, mortality-to-settlement coupling and current-only compatibility paths after all callers/tests migrate.

## 15. Acceptance criteria

- Selecting a year does not mutate canonical domain records or process any annual stage.
- A character born in 1900 and deceased in 1920 resolves alive in 1919 and deceased in 1920/1921.
- The same rule is used by all character lists, age calculations, eligibility checks and related projections.
- Relationships, appointments, residence, employment and household membership remain visible before their dated end year.
- Death consequences become effective from their recorded year and do not erase earlier state.
- Historical finance balances can be reconstructed without carrying later payments backwards.
- Recalculating one year does not duplicate or corrupt another year's outcomes.
- Editing a source fact changes only the intended derived years and reports downstream effects.
- Partial failure is retryable without duplicate payments, awards, learning or succession.
- Legacy records with missing dates are handled explicitly and are never assigned invented dates.
- The implementation remains a practical worldbuilding simulation, not a full accounting or event-sourcing platform.

## Source files inspected

- `DataManager.html`
- `js/core/time.js`, `js/core/state.js`, `js/core/world.js`, `js/core/accessors.js`
- `js/character/character-state.js`, `character-queries.js`, `character-view-models.js`, `character-lifecycle.js`, `character-commands.js`, `mortality-queries.js`, `family-commands.js`, `family-queries.js`
- `js/relationships/relationship-commands.js`, `relationship-queries.js`, `relationship-integrations.js`
- `js/ranks/rank-issues.js`
- `js/government/government-assignment.js`, `government-queries.js`, `government-office-release.js`
- `js/location/location-commands.js`
- `js/households/household-queries.js`, `household-economy.js`, `household-orchestration.js`, `residence-system.js`
- `js/economy/employment-history.js`
- `js/education/education-annual.js`
- `js/events/annualProcessing.js`, `timeline-core.js`, `events-queries.js`, `eventLogger.js`
- `js/settlement/settlement-annual-processor.js`
- `tests/annual-processing-workflow.test.js`, `tests/historical-character-state.test.js`

**Audit boundary:** This is a repository-wide architecture audit of the main temporal data owners, annual orchestration and connected domain projections. It is not a claim that every individual UI component or every legacy boolean read in the repository has been exhaustively migrated or proven. Those call sites are included as migration work, not silently declared correct.
