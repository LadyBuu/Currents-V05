# ANNUAL-01 — Education Progression Replay Design

**Status:** Design proposal; implementation not authorised by this document alone.  
**Date:** 2027-01-02  
**Scope:** Cumulative student learning, qualification outcomes and safe correction/replay.  
**Non-goals:** Changing tuition, school finance, settlement funding, degree policy or curriculum rules.

## Executive decision

Keep the existing fail-closed rule: annual learning may advance only the live world year, and an earlier year must not be rewritten while progression is cumulative and non-reversible.

The next implementation should introduce source-keyed annual progression effects and a replay coordinator that can replace one student's annual outcome and deterministically rebuild every later annual outcome. It must not be implemented as "run the same increment again". A corrected earlier year can reduce a later cumulative level, and the current role-skill command explicitly never lowers a skill.

## Current repository contract

The current implementation has useful safety boundaries:

- `_advanceStudentYearWithinTransaction` refuses to process a year earlier than the live world year. If a later progression year already exists, it returns `historical_progression_not_supported`.
- A completed `progressionHistory` entry for the same year is the idempotency marker. A retry does not apply the same annual gain twice.
- Each student-year captures an `inputSnapshot` containing student state, institution learning configuration, selected degree/curriculum, life-at-year, and proficiencies before learning.
- The stored outcome contains skill gains, credits, completed discipline IDs, qualification awards and readiness. Skill-gain rows currently retain `gain` and `newLevel`, but not a stable source key or the previous level.
- Each student's annual learning uses a `CrossDomainTransaction` with CharacterState and EducationState snapshots. Character/Education notifications and RoleCommands events are staged and discarded on rollback.
- Role-skill progression is written through `RoleCommands.recordCharacterSkillProgress`, which calls the character profession update with an effective year. That command is explicitly monotonic: it can raise a skill but never lowers it.

The existing transaction protects a single forward annual attempt. It does not provide source-specific replacement or replay of an already-completed year. The input snapshot improves auditability, but it is not itself a reversible ledger.

## Required invariants

1. **One annual source identity:** a student's annual outcome at an institution and year has one stable source key, independent of retry count.
2. **Replacement, not addition:** correcting the same student/institution/year replaces that source's effects. It must never append a second copy of the same annual gain, credit or award.
3. **Chronological rebuild:** changing year Y requires recomputing Y and every later annual outcome whose result depends on the changed cumulative proficiency or qualification state.
4. **Preserve unrelated changes:** manual progression and progression from other sources must remain distinguishable from annual Education effects. Replay may remove or replace only the annual source contributions it owns.
5. **Atomic student replay:** subject progress, role skills, literacy state, qualification awards, credits, completed disciplines, progression history and notifications either all commit or all roll back.
6. **Deterministic calculation:** replay uses the same versioned learning rules and recorded external inputs. It must not depend on today's mutable curriculum or institution settings.
7. **Unknown means stop:** legacy progression without sufficient provenance is not assigned invented before-values. If the replay chain cannot be reconstructed, refuse the correction without mutation.
8. **Current forward processing remains idempotent:** the new ledger must preserve the existing same-year retry guarantee.

## Proposed record shape

Extend each annual `progressionHistory` outcome with:

- `schemaVersion` and `algorithmVersion`;
- `sourceKey`, canonically derived from institution ID, student ID and world year;
- `status` and a replayability marker;
- an immutable `inputs` section for exogenous inputs: institution learning rate, degree/curriculum selection, discipline identifiers and credits, qualification-award rules/version, and life-at-year result;
- an `effects` list containing one source-keyed effect per changed target;
- derived annual totals for credits, completed disciplines, qualification awards and readiness.

Each effect should identify its target and source, and retain enough information to reverse and replace only that source:

- target kind: subject proficiency, profession skill, literacy state, qualification award or other Education-owned progression output;
- target ID / curriculum item ID;
- `beforeValue`, `afterValue` and `delta` where the target is numeric;
- `sourceKey`, effective year and source kind;
- the rule/version used to calculate the result.

The existing `inputSnapshot` can remain as an audit/debug record. It should not be treated as the replay command: fields such as `proficienciesBefore`, `roleSkills` and `subjectProgress` are derived state and become stale when an earlier year is corrected.

## Replay algorithm

For a correction beginning in year Y:

1. **Preflight without mutation.** Validate the student, institution, year range, source-key coverage and the complete progression chain from Y through the last processed year. Confirm that every affected annual effect can be removed or replaced and that no untracked mutation invalidates the chain.
2. **Capture a transaction snapshot.** Snapshot the student's canonical character state and the institution/student Education record. Stage all notifications and events. Persistence belongs to the replay transaction, not to an inner per-year helper.
3. **Remove owned annual effects.** Remove the old annual source contributions from the affected year onward, in reverse chronological order. Preserve manual and unrelated source contributions.
4. **Replay chronologically.** For each year from Y to the previous high-water mark, rebuild derived inputs from the newly reconstructed state, then apply the stored exogenous inputs through the versioned learning rules. Do not reuse stale pre-year proficiency snapshots from the original run.
5. **Rebuild Education aggregates.** Recalculate credits, completed discipline IDs, qualification awards and the high-water marker from the replacement annual outcomes. Awards need stable source identities so a correction cannot duplicate or accidentally retain an obsolete award.
6. **Commit once.** Replace the affected progression history and canonical character/Education state together. Flush notifications/events only after persistence succeeds.
7. **Fail atomically.** Any calculation, write, persistence or rollback failure aborts the whole student replay. If rollback cannot be confirmed, surface a fatal partial/unknown result and block later persistence, matching the existing EDU-02 contract.

A correction to an earlier year must not be implemented by setting the current level to that year's old `newLevel`. That would erase valid manual changes and later annual contributions. Rebuild the chain from source-owned effects instead.

## Cross-module API handoff

Education owns annual orchestration and the Education-side outcome ledger. The following source-aware capabilities are required before replay can be enabled:

- **Character progression commands:** apply, replace and remove a subject-proficiency contribution by source key, while preserving manual and other-source changes.
- **Role skill progression:** a source-aware equivalent of `recordCharacterSkillProgress` that can replace or remove one annual contribution. The existing command is monotonic and cannot reverse a corrected gain.
- **Literacy:** source-aware literacy transitions and event identity, so replay can correct the effective year without duplicate `STUDENT_BECAME_LITERATE` events.
- **Qualification awards:** stable award identity and source ownership, with replacement/removal semantics.
- **Transaction boundary:** the replay transaction must include every state owner affected by these commands and must stage all corresponding events/notifications.

Role Manager implementation is an owner handoff. This proposal does not authorise changes to `js/roles/` or other cousin-owned manager files. Agree the API contract with the owner before implementation.

## Legacy and migration policy

- Existing records with only `lastAnnualProcessedYear` remain compatibility high-water marks, not proof of reversible annual effects.
- Existing `progressionHistory` snapshots without source-keyed before/after effects are audit evidence, not automatically replayable history.
- Do not infer a missing `beforeValue` by subtracting a stored gain from today's level; intervening manual or other-source changes may exist.
- A record becomes replayable only when every affected year and every affected target has verified source ownership and a complete chain.
- Until then, retain `historical_progression_not_supported` and report the exact missing provenance boundary.

## Regression acceptance criteria

Tests must prove:

- retrying an unchanged student-year applies no duplicate effect;
- correcting year Y replaces the old Y source effect;
- every later year is replayed in order and receives recomputed pre-year values;
- a correction that lowers a prior annual gain also lowers only the affected annual contribution, without erasing manual or unrelated gains;
- role-skill, subject-progress, literacy and qualification changes are all replaced consistently;
- credits and completed disciplines are derived from the new annual outcomes without duplication;
- an award earned in the original outcome but not the corrected outcome is removed only if owned by that annual source;
- death, withdrawal, graduation and changes in degree/curriculum inputs are respected at each replayed year;
- a missing/legacy source key refuses replay before any mutation;
- failure during any later replay year or final persistence restores all earlier replayed years and discards staged events;
- an unconfirmed rollback blocks the final annual flush and is reported as fatal partial state.

## Corrections from the code review (2027-01-02)

Where these differ from the sections above, these win.

### 1. The replay unit is the student, not the student-year at one institution

Two institutions can teach the same subject to one student in the same year, into one shared proficiency. Rebuild all of a student's events together, ordered by world year, then by a recorded `sequence` within the year. A year's outcome with no reliable order against another writer of the same subject that year is not replayable.

### 2. Source keys

`edu-annual:v1:{institutionId}:{studentId}:{year}`, each ID passed through `encodeURIComponent`. An effect key appends `:{targetKind}:{targetId}`. A retry, a degree change or a curriculum edit does not change the key.

### 3. Store the requested gain

`calculateLearningResult` caps at 100. `newLevel` and the applied `gain` depend on what came before, so each effect must store `requested` (the input) alongside `before` and `after` (results, recomputed on replay).

### 4. Repeated reconciliation

Each outcome stores `inputDigest`: a hash of its immutable `inputs`, serialised with sorted keys, plus `algorithmVersion`. Reconciliation then has three cases:

- no outcome for the source key: create it (current year only, until replay is enabled);
- same digest: do nothing, write nothing, emit nothing;
- different digest: replace that source and rebuild forward.

### 5. What counts as a correction

Only an explicit, dated change to a historical fact: death or resurrection year, enrolment, withdrawal or graduation year, degree entry year, or a user's correction of that year's outcome. Editing today's curriculum, learning rate or degree definition is **not** a correction and never changes a stored year. A year after a backdated death or withdrawal is replaced with nothing.

### 6. Role skills are a floor, not a sum

`recordCharacterSkillProgress` raises a skill to the subject level and ignores lower values, so annual gains cannot be subtracted from it. Role skill must be recomputed as the highest value any remaining source supports. That needs every role-skill writer (annual, apprenticeship, teaching, manual) to record a dated source. Until they do, a student with role-type curriculum items is not replayable.

### 7. Manual edits must be recorded

The Character Manager Skills tab sets literacy level directly. Replay treats a manual edit as a dated `set` event that overrides what came before it. Edits made without a dated event break the chain: compare the rebuilt level with the stored one before any correction, and refuse on mismatch.

### 8. Missing evidence is not zero

`getProficiency` returns 0 both for "no record" and for a recorded zero. Each effect stores `existedBefore`. Removing the only source that created a record deletes the record rather than leaving a zero. A level that existed with no known value is `null`, and refuses replay.

### 9. Migration and rollback

- Migration adds nothing to old outcomes. Replay begins at a per-student `replayBaseline` (`year`, `schemaVersion`, every Education-owned level, and which records exist), written the first time a source-keyed year is processed. Years before it stay forward-only.
- The baseline is a dated observation, not a claim about how the levels were earned.
- Older app versions must keep ignoring the new fields: keep writing `lastAnnualProcessedYear`, `skillGains` and `year` as now.
- Turning replay off again is safe: the new fields are inert without the coordinator. Do not delete them.

## Replay planner contract

The first implementation step is a pure planner, `js/education/education-replay.js`, exposing `window.EducationReplay`. It reads no globals and writes nothing. `tests/education-replay-contract.test.js` covers it and starts running when the file appears.

| Call | Behaviour |
|---|---|
| `sourceKey(institutionId, studentId, year)` | The key in section 2. |
| `replaceSource(events, sourceKey, replacement)` | A new event list; `null` removes the source. |
| `rebuild({ baseline, events })` | `{ known: true, levels, effects }`, or `{ known: false, reason }` with no levels. |

`baseline` maps subject keys to a level; an absent key means no record, `null` means unknown. Events are `{ type: 'annual', year, sequence, sourceKey, gains: [{ key, requested }] }` or `{ type: 'set', year, sequence, key, level }`. Reasons: `missing_provenance`, `unknown_baseline`. Effects carry `before`, `after` and `existedBefore`.

The planner covers subject proficiency only. Literacy, credits, awards and role skills are derived by the coordinator from its result, with their own tests, in the steps listed above.

## Implementation order

0. Build the pure planner to the contract above.
1. Agree source-aware command contracts with Character and Role owners.
2. Add the source-keyed outcome/effect schema in Education, while leaving historical replay disabled.
3. Add source-specific apply/replace/remove commands and isolated tests.
4. Add the student replay coordinator behind explicit preflight checks.
5. Add multi-year correction and rollback tests.
6. Enable historical correction only after all contracts and exact-head Node plus Chromium/browser-storage CI pass.

Until step 6 is complete, forward-only processing is the supported behaviour.
