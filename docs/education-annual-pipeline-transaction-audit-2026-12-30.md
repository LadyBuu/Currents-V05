# EDU-02 — Annual Education Pipeline Transaction Audit

**Date:** 2026-12-30  
**Status:** Complete  
**Repository:** `LadyBuu/Currents-V05`

## Scope

The annual Education workflow spans student learning and readiness, continuing tuition, optional auto-graduation, settlement education budget allocation, school finances and persistence. A single global rollback would cross too many independently owned domains and existing money-movement commits. EDU-02 therefore uses explicit durable stages with truthful partial-completion reporting.

## Durable stage boundaries

1. **Student learning and readiness**
   - Each student's annual learning advancement runs inside a CrossDomainTransaction.
   - Character and institution state are snapshotted before learning writes.
   - When persistence is enabled, the student transaction owns its save and rolls back if that save fails.
   - A student failure is reported separately; a rollback that cannot be confirmed blocks the later final flush.

2. **Continuing tuition**
   - Each tuition payment is a CrossDomainTransaction covering the household debit/expense ledger and the institution's tuition payment record.
   - The household debit uses the existing HouseholdEconomy command with deferred persistence.
   - Household and Education notifications are staged until commit and discarded on rollback.
   - The transaction persists once after both records are updated.
   - A failed institution write restores the household. Failed compensation is surfaced as partial rather than reported as a successful rollback.
   - The year payment remains idempotent.

3. **Auto-graduation**
   - Each eligible student uses the EDU-01 graduation transaction.
   - Annual processing passes its persistence choice explicitly instead of leaving an accidental save to a later stage.

4. **Settlement budget allocation**
   - Each settlement allocation is one transaction covering every institution at that location.
   - The transaction persists once after all institution updates.
   - A rejected institution update restores the full institution set. Persistence and compensation failures are reported explicitly.

5. **School finances**
   - Public funding and private school profit each persist the institution's annual funding/profit record after the money movement.
   - If the institution record cannot be persisted, the settlement debit or household owner transfer is reversed.
   - Unsuccessful compensation is retained in the finance error result, including partial and compensationSucceeded, so the annual pipeline can block a later flush.

6. **Final annual flush**
   - The global and single-institution entry points flush successful remaining writes, including withdrawals.
   - If an earlier cross-domain operation cannot confirm rollback, the final flush is blocked. This prevents a later save from silently making a known partial state durable.
   - persist:false is propagated to Education-owned learning, tuition, graduation and budget stages. School-finance stages are skipped in this mode because their owning Household and Settlement commands have their own durable commit boundaries.

## Partial-completion contract

The annual result retains per-stage errors and transaction details, including rollback errors, compensation status and partial-commit indicators. Earlier successful durable stages remain committed when a later stage fails. The pipeline does not claim that the entire year was rolled back when only one later operation failed.

Both processAnnualEducation and processAnnualInstitution now:
- report failed withdrawals rather than silently ignoring them;
- preserve transaction and compensation details from tuition, budget and finance failures;
- block final persistence when a rollback cannot be confirmed;
- return a fatal partial status for learning, withdrawal or persistence failures.

## Regression coverage

Tests cover:
- tuition success, idempotency and deferred persistence;
- tuition institution-write failure and household rollback;
- failed household rollback reporting;
- tuition persistence failure and compensation reporting;
- household and Education notification staging;
- settlement budget success, rollback, persistence failure and compensation reporting;
- public funding persistence failure with successful and failed settlement compensation;
- private profit persistence failure with successful and failed owner compensation;
- annual finance aggregation preserving unresolved compensation details;
- annual pipeline persistence ownership and final-flush blocking.

## Verification

GitHub Actions: [JavaScript regression tests](https://github.com/LadyBuu/Currents-V05/actions/runs/52780171871)

- Node: **387 passed, 0 failed**.
- Chromium: **84 passed, 0 failed, 1 skipped**.
- The one skipped test is Story Organiser export/import, deferred to INTEROP-01 and outside EDU-02.
- GitHub Pages build and deployment: **passed**.

## Boundary

EDU-02 coordinates the Education annual workflow through durable stages. It does not turn the entire world simulation into one global transaction. Household and Settlement domains retain ownership of their own money movement and persistence contracts.
