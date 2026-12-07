# Cross-domain transaction audit

**Status — 2026-12-07:** The transaction participant inventory remains a source-level baseline; production participant integration coverage is still outstanding. Phase 3 has additionally fixed a confirmed stale cross-tab save path in `js/core/storage.js`; details and regression coverage are recorded below. The repository-wide sequence is defined in [Repository Audit and Remediation Plan](repository-audit-action-plan.md).

**Scope:** static source audit of the transaction coordinator and every JavaScript file on the default branch. The scan covered 410 `.js` files and identified 16 production `CrossDomainTransaction.execute()` call sites. This is not a browser/runtime test report.

## Coordinator contract

`js/core/cross-domain-transaction.js`:

- Validates all participants before mutation.
- Runs participant preparation, then captures every participant snapshot before the first apply.
- Adds the currently executing participant to the rollback list before invoking its apply function, because apply may partially mutate and then fail.
- Rolls attempted participants back in reverse order.
- Runs optional persistence after all applies and before notifications. A failed persistence triggers rollback and a best-effort compensating save of restored state.
- Closes the active mutation window before invoking `afterCommit`, and exposes `isAfterCommit()` while those callbacks are running.
- Treats `afterCommit` failures as notification failures. They do not undo a transaction whose data has already been persisted.

The last two points are important: an `afterCommit` callback must not require `CrossDomainTransaction.isActive()`. Post-commit-only publishers can instead require `CrossDomainTransaction.isAfterCommit()`, which prevents them from being called before a successful commit. A notification failure must be surfaced rather than misrepresented as a rollback.

## Production call-site inventory

| Area | Call sites | Snapshot / rollback scope | Persistence boundary |
|---|---:|---|---|
| Character creation | 2 | Canonical character collection and family edges; deferred family/religion effects are discarded on rollback | Deliberately caller-managed; character creation module documents persistence as out of scope |
| Character hard deletion | 1 | Full character collection, family edges, children records, household records, relationship records, and canonical enterprise records | Coordinator persistence callback |
| Location deletion | 1 | Government, religion, optional culture, character, household, settlement, and location stores | Coordinator persistence callback |
| Education annual learning | 1 | One student character and the relevant institution; deferred education, character, and role notifications | Per-student transaction is nested in an annual pipeline; the annual pipeline persists once. Single-institution processing explicitly does not persist |
| Education institution lifecycle | 1 | Institution state and character education fields | Coordinator persistence callback |
| Industry ownership / create / delete / lifecycle | 4 | Affected household records and enterprise records, with reverse-index restoration | Caller-managed by the IndustryCommands persistence contract |
| Industry annual processing | 1 | Enterprise and optional household records | Coordinator persistence callback by default; batch processing can opt out and save once after the batch |
| Household enterprise-index repair | 1 | Household enterprise indexes | Coordinator persistence callback |
| Industry owner succession | 1 | All affected enterprise records and optional household sale proceeds | Coordinator persistence callback |
| Role deletion | 1 | Role catalogue, relationship graph, and affected character profession assignments | Coordinator persistence callback |
| Character identity mutations | 2 | Target character record | Coordinator persistence callback |

The inventory distinguishes a transaction's in-memory rollback boundary from its persistence boundary. Character creation and ordinary Industry commands intentionally leave persistence to their documented caller/batch boundary; that is not evidence that the coordinator itself persisted those operations.

## Findings and changes

### Fixed: Household post-commit publishers rejected the coordinator's callback phase

The coordinator deliberately sets `isActive()` to false before calling `afterCommit`. However, HouseholdCommands' post-commit publisher methods required an active transaction:

- `commitTransactionUpdate`
- `commitTransactionEnterpriseIndexRepair`
- `commitTransactionEnterpriseOwnership`
- `commitTransactionLocationCleanup`

Industry and location participants invoked these methods from `afterCommit`, so the guard rejected the very phase in which they were meant to publish. Some callers ignored the returned failure; others converted it into a notification error. The coordinator now exposes `isAfterCommit()`, and these publishers require that post-commit phase rather than the active mutation window. This preserves the restriction against calling them outside a successful transaction while matching the coordinator's actual lifecycle. Deferred mutation APIs still require an active transaction.

### Fixed: Location deletion did not flush or discard deferred character notifications

Character cleanup queues state changes while the transaction is active. The old location `afterCommit` called `notifyTransactionUpdate`, which itself required an active transaction, and ignored its failure. The queued changes were therefore not flushed after a successful deletion. The rollback path also left the queue intact.

Location deletion now flushes CharacterState's deferred changes after commit and discards them after rollback. It also discards deferred Household side effects and Religion command events on rollback. Household location cleanup publication now checks and reports its post-commit result.

### Verified: Existing participant snapshots cover the current cleanup implementations

- Character hard deletion snapshots the full canonical character collection, so RankIssues' edits to other characters' rank assignments are included. RelationshipState's full snapshot includes the apprenticeship relationship edges removed by ApprenticeshipCommands and the registered RelationshipIntegrations delete handler.
- Location deletion's Government and Location adapters retain the pre-apply arrays; their cleanup primitives build replacement arrays rather than mutating those original arrays. Religion cleanup creates replacement arrays and cloned changed records. Culture snapshots deep-clone its canonical records. Settlement snapshots its keyed store. Character and Household snapshots cover their canonical collections and rebuild their derived indexes on restore.
- Role deletion snapshots the affected character profession assignments as well as the relationship graph and role catalogue.
- Education and Industry participants use domain-specific snapshot/restore adapters and defer their notifications until after the coordinator has completed the data phase.

The hard-delete handler registry currently has one production registration, in RelationshipIntegrations, and its mutations are covered by the RelationshipState snapshot. The registry still accepts arbitrary functions without a declared snapshot contract. Any future handler that mutates another domain must either be added to the composite snapshot/rollback boundary or be rejected; the current registration signature does not enforce that automatically.

## Tests and remaining limits

`tests/cross-domain-transaction.test.js` covers partial apply failure, reverse rollback order, rollback failures, persistence failure and compensating persistence, post-commit exceptions, participant-count combinations, and the fact that `afterCommit` runs after the active window closes while `isAfterCommit()` is true, then resets to false.

The GitHub Actions workflow now executes the Node regression suite. The suite passed 31 tests with 0 failures for commit `6bdddbbd39535bb348938252df51d2e99a694b27`. No browser-level storage failure injection, reload verification, or end-to-end domain mutation tests were run; this does not prove storage durability under real browser failures.


## Repository audit clarification — 2026-12-05

The transaction coordinator's participant contract and the 16-call-site inventory below are not evidence that every destructive operation in the application uses the coordinator. In particular, the Diagnostics wipe flow in `js/diagnostics/data-wipe.js` currently implements its own snapshot, broad reference-cleanup, persistence, and rollback path. Its rollback boundary is incomplete because the reference traversal can mutate collections outside the configured wipe-field snapshots. This is tracked as a P1 finding in [Overall Systems Audit](overall-systems-audit.md) and must be addressed in Phase 1.

Do not solve this by wrapping the current wipe function in the coordinator without first defining all affected participants and their complete snapshots. The reference cleanup must have an explicit field policy and a complete rollback boundary.

The original documentation refresh did not execute tests. Subsequent GitHub Actions execution passed the current Node regression suite (31/31). Production participant combinations, browser storage failure injection, and reload durability checks remain open verification work.
 

## Verification update — 2026-12-05

The original test-execution limitation is superseded. A GitHub Actions workflow now runs the repository's Node regression suite on pushes and pull requests. The first run exposed two cross-realm assertion defects in the wipe tests; those assertions were corrected. The run for commit `d42e20fe6c34046d8b39eb8a77342c8fc1968598` completed successfully.

That execution also led to a new P1 finding in the coordinator itself: after persistence failed, it attempted a compensating save even when a participant rollback had failed. This could persist partially restored state. Both normal-failure and exception-failure paths now skip compensation unless every attempted participant rollback succeeded, and report the skipped compensation as a rollback error. Regression coverage is in `tests/cross-domain-transaction.test.js`.

This does not replace browser/localStorage failure injection or production integration tests. The coordinator's contract is now safer, but transaction atomicity still depends on each production participant snapshotting every state it mutates.


## Phase 3 persistence finding — 2026-12-07

### Fixed on branch `phase-3-persistence-reliability`: ordinary saves could overwrite a newer cross-tab payload

**Severity:** P1 data-loss risk.

**Cause:** The storage module detected a remote storage event while local data was dirty and displayed a conflict banner. However, `saveMasterData()` and its debounced path did not enforce the conflict state. A scheduled save could therefore write the stale local world over the newer stored world without an explicit user choice. The documented conflict policy promised explicit reload or keep-local resolution, but the persistence boundary did not enforce it.

**Change in `js/core/storage.js`:**
- Track the exact storage payload last successfully observed by this tab.
- Before an ordinary save, compare the current stored payload with that baseline.
- If the payload changed, refuse the write, retain dirty in-memory state, and surface the conflict.
- Refresh the baseline after successful loads, migrations, and saves.
- Permit a single overwrite only while executing the explicit `resolveCrossTabConflict('keep-local')` action. The override is consumed by that save attempt.

**Regression coverage:** Added `tests/storage-cross-tab-conflict.test.js`. It exercises a stale debounced save against a newer external payload, explicit keep-local resolution, explicit reload, and a subsequent save using the refreshed baseline.

**Limit:** This is optimistic compare-before-write protection. The browser's localStorage API does not provide an atomic compare-and-swap operation, so this does not claim a formal multi-writer lock or eliminate every possible simultaneous-tab race. A stronger revision/lease protocol would be a separate design decision.

**Verification:** GitHub Actions run [47878221635](https://github.com/LadyBuu/Currents-V05/actions/runs/47878221635) passed 62 Node tests and 4 Chromium browser tests. The browser suite now includes two real same-origin pages sharing localStorage; it verifies the remote write remains durable while the stale tab is dirty, and that only explicit keep-local resolution replaces it. Broader storage/runtime scenarios and the rest of Phase 3 remain open.
