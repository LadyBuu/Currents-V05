# EDU-01 — Graduation Transaction Boundary Audit

**Date:** 2026-12-30  
**Status:** Complete  
**Repository:** `LadyBuu/Currents-V05`

## Scope

Graduation must not leave the institution roster, the student's character record, a granted role, curriculum progress, literacy, Education history or institution reputation in conflicting states when a required step fails.

## Implementation

- `EducationCommands.graduateStudent` now coordinates graduation through `CrossDomainTransaction`.
- The transaction snapshots the canonical Education institution and the student's canonical Character record before mutation.
- Institution roster/alumni updates, the combined character graduation/history write, role assignment, curriculum proficiency caps, literacy progression, Education history events and reputation changes occur inside the transaction.
- Character, Education and Role notifications are staged while the transaction is active. They are flushed only after successful commit and discarded on rollback.
- Curriculum proficiency caps use the new `CharacterCommands.updateSubjectProgressBatch` command. It validates the complete set of keys and applies all updates through one CharacterState write.
- A failed role grant, character write, progress batch, literacy update, Education history event, reputation update or persistence attempt aborts graduation and restores the institution and character snapshots.
- Manual graduation owns its durable save. The graduation modal no longer performs a second save.
- Annual auto-graduation passes `persist: false`, leaving the annual pipeline's existing single final save boundary intact. The broader annual pipeline transaction remains EDU-02.
- Transaction rollback failures are surfaced through `transactionCode`, `rolledBack` and `rollbackErrors`. The command does not claim successful rollback when restoration or compensating persistence cannot be confirmed.

## Regression coverage

Tests cover:
- successful graduation and single-save behaviour;
- deferred notification publication after commit;
- role-grant failure;
- curriculum batch failure after earlier graduation writes;
- missing Education graduation-history event;
- reputation update failure;
- persistence failure and honest reporting when the compensating save also fails;
- annual auto-graduation delegating persistence to the annual pipeline;
- the graduation modal avoiding a duplicate save.

## Verification

GitHub Actions: [JavaScript regression tests](https://github.com/LadyBuu/Currents-V05/actions/runs/52770257433)

- Node: **375 passed, 0 failed**.
- Chromium: **84 passed, 0 failed, 1 skipped**.
- The one skipped browser test is Story Organiser export/import, deferred to INTEROP-01 and outside EDU-01.
- Pages build/deployment: passed.

## Boundary

EDU-01 covers one graduation operation and its immediate domain side effects. EDU-02 remains responsible for the wider annual Education pipeline, including learning, tuition, Settlement funding, school finances and whole-pipeline persistence/compensation.
