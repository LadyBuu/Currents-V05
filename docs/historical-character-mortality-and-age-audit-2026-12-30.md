# Historical Character State: Mortality and Age Caller Audit

**Date:** 2026-12-30  
**Scope:** First-pass audit of the new `getCharacterLifeStateAtYear` contract against the current mortality and age implementation. This is a source inspection, not a claim that every UI consumer has been migrated.

## Findings

### 1. The new resolver is isolated

`js/core/time.js` exposes `getCharacterLifeStateAtYear(character, year)` as a pure historical-state calculation. The helper is not yet used by the existing lifecycle or annual-processing paths. Its tests prove the helper's contract, not application-wide historical correctness.

### 2. Annual processing invokes mortality with the wrong temporal context

In `js/events/annualProcessing.js`, `_processCharacterAging(year, options)` receives the selected processing year, but calculates age through `calculateAge(character.birthYear, false, null)` without passing that year. It then calls `CharacterLifecycle.applyAgingMortality(character, 1)` without an explicit `startYear`. The lifecycle method therefore defaults to the current world year and evaluates one year ahead, rather than evaluating the requested `year`.

This is a concrete selected-year correctness defect. It also means the displayed age in the processing result can disagree with the mortality year being evaluated.

The same loop skips any character with `character.isDeceased` before historical state is considered. A character currently marked deceased cannot be evaluated as alive in an earlier selected year.

### 3. Mortality simulation is destructive and not historical-state aware

`js/character/character-lifecycle.js` evaluates each future year using the explicit year and age, but obtains candidates from `CharacterState.getLivingCharacters()` and filters live records using the persistent `isDeceased` flag. When mortality fires, `_die` calls `CharacterCommands.markDeceased`, permanently changing the canonical character record, then dispatches family, rank, relationship and location death handlers.

The death cascade can partially fail after the character record has already been changed. Existing handlers are cleanup/mutation operations, not dated projections. Re-running an earlier year cannot restore the previous relationship, family, rank or leader assignment state.

The lifecycle module also invokes settlement annual processing once for each simulated mortality year. This couples mortality simulation to settlement financial mutation and is another reason not to reuse `advanceMortality` as a general historical-year recalculation mechanism.

### 4. Lifecycle age helpers still use current-state assumptions

The lifecycle's `_ageOfProjection` uses the permanent deceased flag to cap age at `deathYear`; otherwise it reads `window.getCurrentYear()`. It has no explicit-year parameter. `_resolveAge`, `getLifeStage`, `getAgeGroup`, `isElderly` and `groupCharactersByAgeGroup` inherit this current-year behaviour.

Consequently, passing a character object into these helpers while viewing an earlier year does not resolve age for that selected year. `groupCharactersByAgeGroup` also excludes deceased characters using the permanent flag, which excludes them even when the selected historical year predates their death.

### 5. Timeline event visibility is not the same as historical state

`js/events/timeline-core.js` collects death events only when both `isDeceased` and `deathYear` are truthy. This suppresses dated death facts if the legacy boolean is inconsistent, and it does not expose a general selected-year character state. Timeline collection should continue to represent recorded facts; current/historical life status should be resolved separately.

### 6. The current age API has a semantic trap

`time.js`'s existing `calculateAge` accepts `isDeceased` and `deathYear` separately from `currentYear`. That API can calculate age at death, but callers must supply the correct historical death status themselves. A persistent current `isDeceased` boolean is not a valid substitute for status at the requested year. The new resolver should become the source for that decision rather than adding more ad-hoc boolean checks.

## Required migration

1. **Fix annual-processing year propagation.** Pass the requested year explicitly through age and mortality evaluation. Do not let an annual stage silently use current year + 1. This must be accompanied by tests proving the exact year evaluated.
2. **Separate mortality preview from death commitment.** A historical-year review must not randomly generate and permanently commit a new death merely because the user selected or recalculated that year. Mortality simulation should be an explicit action that creates a dated death fact.
3. **Represent death as a dated source fact.** Preserve death cause and provenance as a record with an effective year. Resolve alive/deceased state from that fact for any selected year.
4. **Replace death cleanup with dated consequences.** Family, relationship, rank, office/leader-term and other consequences must be ended/effective from the death year, not destructively removed. Do not attempt to reconstruct history from already-mutated current records.
5. **Add explicit-year age and grouping APIs.** Character projections, life stage, age group, elderly checks and grouping must accept/use the selected year and derive deceased exclusion from the resolved state.
6. **Keep financial processing out of mortality.** Remove settlement annual processing from the mortality loop once the annual coordinator's responsibilities are migrated to independent year-specific outcome stages.

## Test requirements

- A character with a recorded 1920 death is included as alive in 1919 and excluded as deceased in 1920 and 1921.
- Age and life-stage results use the selected year, not `masterData.data.currentYear`.
- Annual processing of 1920 evaluates 1920, not current year + 1.
- Merely changing the selected year does not invoke mortality or mutate character/domain records.
- An explicit mortality action records a dated death fact; viewing an earlier year does not erase it or replay the death.
- Death consequences remain visible before the effective death year and take effect from that year onward.
- Timeline death facts remain visible independently of the current legacy boolean.
- Repeating a year review does not duplicate death records, settlement processing or financial outcomes.

## Source files inspected

- `js/core/time.js`
- `js/character/character-lifecycle.js`
- `js/events/annualProcessing.js`
- `js/events/timeline-core.js`
- `tests/historical-character-state.test.js`

## Boundary

This audit does not claim the entire repository's age/mortality caller inventory is complete. The next pass must enumerate all call sites and UI projections before changing public signatures or migrating consumers.
