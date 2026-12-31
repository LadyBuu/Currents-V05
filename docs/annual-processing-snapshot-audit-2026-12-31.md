# Annual Processing Snapshot Audit — 2026-12-31

## Purpose

This audit checks whether the legacy annual-processing pipeline honours its explicit `year` argument, whether its side effects are safe to retry, and whether it can be used as the engine for selected-year historical reconciliation.

It cannot yet. The pipeline mixes current-state reads, forward-only progression, dated financial events and one-time transfers. The durable per-year run lock is therefore still necessary. Removing it before the stages are migrated would allow duplicate or contradictory outcomes.

## Confirmed findings

### 1. Character aging and mortality

File: `js/events/annualProcessing.js`, `_processCharacterAging`.

- The stage calculates age using `calculateAge(birthYear, false, null)` without passing the selected year. The fallback uses `year - birthYear`, but the preferred helper is current-year based.
- It checks for `CharacterLifecycle.applyAgingMortality`. The current `character-lifecycle.js` export does not define or expose that method. Its supported simulation API is `advanceMortality(yearsAdvanced, options)`.
- Consequently, this annual stage can report characters as aged without applying the intended mortality evaluation.
- Replacing the missing call with `advanceMortality` is not a safe one-line fix. That API is a forward simulation which mutates canonical death state and dispatches cross-domain death consequences. It is not a historical snapshot resolver and should not be used to reroll old years.

**Required direction:** keep historical life state read-only through `CharacterQueries.getCharacterAtYear`. Treat mortality as a forward-only event-generation operation with an explicit start year and deterministic operation identity. Do not generate or reverse death events merely because the user changes the selected snapshot year.

### 2. Character salary processing

File: `js/events/annualProcessing.js`, `_processCharacterSalaries`.

- The original implementation filtered on the current permanent `isDeceased` flag and resolved the current household. That could exclude someone who was alive in the selected year or pay a salary into a household they had not yet joined.
- PR #160 changes this stage to resolve character life state and household membership at the selected year.
- Profession data is still read from the existing current profession source because professions are not part of the CharacterQueries projection contract. The domain needs dated profession/employment records before historical salary eligibility can be considered fully complete.

### 3. Tuition

File: `js/events/annualProcessing.js`, `_processTuitionPayments`.

- The original stage called `trackTuitionExpense` and then `updateHouseholdWealth` with the same negative amount.
- `HouseholdEconomy.trackTuitionExpense` already reduces household wealth and records the dated tuition/wealth-ledger event. The second call therefore debited the same tuition twice.
- The original stage also used current student graduation/death state and current household membership for an explicit selected year.
- PR #161 removes the duplicate debit and uses historical character and household projections. It uses enrollment and graduation years where recorded. Legacy student records without dates remain a compatibility limitation.

### 4. Education progression and apprenticeship

The education annual pipeline writes student progression and withdrawal/graduation outcomes. Its `lastAnnualProcessedYear` marker is a monotonic skip guard, not a complete reconciliation contract. It cannot safely correct an earlier year's inputs or reverse a later progression outcome simply because the selected year changed.

**Required direction:** dated student progression facts and year-keyed derived outcomes must be separated before education progression joins automatic selected-year reconciliation. Do not weaken the existing guard as a shortcut.

### 5. Government payroll

File: `js/government/government-commands.js`.

- The legacy annual processor called `GovernmentCommands.processGovernmentSalaries`, but GovernmentCommands did not export or implement that method. The annual stage therefore silently did nothing.
- PR #159 implements the missing stage using assignments active in the selected year, historical character state and historical household membership. It supports dry-run reporting and surfaces payment errors.
- The payment is still a one-time annual transfer. It is not yet a reversible, source-keyed payroll reconciliation operation.
- Salary calculation uses dated assignment experience and salary overrides, but its prosperity modifier comes from the current Settlement prosperity projection. Settlement prosperity currently has no year-indexed query, so historical salary values can still differ from the true historical snapshot.
- The current payment path credits the receiving household but does not debit a corresponding Government/Settlement treasury. This is a one-sided transfer and must not be mistaken for a fully funded payroll flow. The source of Government payroll funds and its treasury posting remain an ECON-FLOW-01 policy/implementation gap.

### 5a. Resident tax collection

File: `js/events/annualProcessing.js`, government tax stage.

- The annual processor conditionally calls `GovernmentCommands.collectAllHouseholdTaxes`.
- The current `GovernmentCommands` export does not define that method, and a repository-wide code search found no implementation under that name. The annual stage therefore silently skips resident tax collection.
- This is not a safe place to invent a tax formula. The tax base, rate ownership, exemptions, payer eligibility, recipient treasury and reversal rules need to align with the existing settlement economy model.

**Required direction:** identify the canonical resident-tax assessment source and collection destination, then implement one explicit-year collection operation with stable payment identity. Keep assessment, forecast and actual collection distinct. Until then, report the stage as unavailable rather than presenting a successful zero-tax result.

### 6. Household annual economy

File: `js/households/household-economy.js`, `processAnnualEconomy`.

This stage is further along than most of the pipeline:
- It replaces the existing `annual_economy` wealth-ledger event for the requested year instead of blindly appending another annual budget event.
- It recalculates the year-specific derived wealth outcome from the current source facts.
- Recurring transfers use occurrence keys.

This is a useful precedent, not proof that the full annual workflow is repeatable. Other stages still create non-repeatable transfers or progression changes.

### 6a. Dry-run boundary

The legacy `processFullAnnualUpdate` accepts `dryRun`, but the flag is not a pipeline-wide read-only guarantee:

- Character salary and tuition stages check it before applying payments.
- Government payroll receives it and avoids salary credits.
- Industry annual processing is invoked without forwarding the flag.
- Settlement annual processing is invoked without forwarding the flag.
- Household annual processing ignores the supplied options and performs its normal mutation.

Therefore, a caller must not assume `processFullAnnualUpdate(year, { dryRun: true })` is safe against writes. The annual UI currently avoids offering a dry-run mode, but the programmatic API still exposes the misleading option.

**Required direction:** either implement and test read-only preview support in every stage, or reject the full-pipeline dry-run option until that contract exists. Do not silently run mutative stages during a preview.

### 7. Annual run lock

File: `js/events/annualProcessing.js`, `processFullAnnualUpdate`.

The durable `annualProcessingRuns` record rejects a second attempt for the same year, including a previous incomplete attempt. This is restrictive, but currently protects against replaying stages that are not idempotent.

Do not remove the lock or route the legacy annual pipeline through `YearReconciliation` until every included stage has:
1. an explicit selected-year read contract;
2. stable source/operation identity;
3. a safe retry and partial-failure strategy;
4. correction semantics that replace or reverse only that year's derived outcome;
5. regression tests for changed source facts, character death/resurrection and household movement.

## Recommended sequence

1. Keep the legacy annual run lock.
2. Complete the selected-year read migration for each annual stage.
3. Separate forward-only random event generation from historical snapshot projection.
4. Add source-keyed replacement/reversal for payroll, tuition, taxes and other one-time transfers.
5. Give education progression and apprenticeship outcomes explicit dated histories.
6. Add historical prosperity inputs or clearly limit prosperity-dependent calculations to the current year.
7. Only then migrate safe domain stages into the selected-year reconciliation coordinator.
8. Retire the legacy annual workflow and lock after all required callers have moved.

## Verification notes

- PR #159: annual Government salary stage implementation and tests.
- PR #160: historical life/household reads for character salary processing.
- PR #161: single tuition debit and historical tuition eligibility/household reads.
- The PRs are independent and each includes regression tests. PR #175 is merged; its pre-merge branch run failed one historical-state assertion and had browser harness timeouts, while the post-merge main Node run passed. Do not treat the browser-storage run as verified until it completes.
- No Matchmaker files are in scope.
