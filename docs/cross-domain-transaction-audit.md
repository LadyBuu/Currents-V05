# Cross-domain transaction audit

**Status — 2026-12-05:** This is a source-level audit. Test execution and browser/storage failure verification remain outstanding. The repository-wide sequence is defined in [Repository Audit and Remediation Plan](repository-audit-action-plan.md).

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


## Verification update — 2026-12-09: Industry owner succession

A focused review of the production owner-succession participant found three gaps in `IndustryCommands.resolveOwnerDeath`:

- The Industry participant ignored a rejected `_updateEnterprise` result, allowing a partially applied multi-enterprise succession to proceed to persistence.
- Its rollback ignored rejected restore results, which could falsely report that all enterprises had been restored.
- The Household sale-proceeds participant used `updateHousehold(..., { deferCommit: true })` but had no `afterCommit` publisher. It also snapshotted only wealth even though the update changes the Household record's `updatedAt` field.

PR #9 merged into `main` as `401f04041198b20d794712b6e5629555b1f7ed33`. The fix checks every enterprise update and restore, validates transaction dependencies and snapshots, preserves rollback status/error details in the command result, snapshots/restores the complete Household record for sale proceeds, and publishes the deferred Household update through `commitTransactionUpdate` after commit. Notification errors are returned to the caller.

Regression coverage in `tests/industry-owner-succession-transaction.test.js` uses the real coordinator and production IndustryCommands module. GitHub Actions run [48325332253](https://github.com/LadyBuu/Currents-V05/actions/runs/48325332253) passed **74/74 Node tests and 9/9 Chromium tests**. It exercises partial apply failure, rollback failure, successful sale notification phase, and complete Household restoration after a partially failed sale update.

This is the first production-participant correction in the broader 16-call-site audit. The remaining call sites still require systematic verification; this update does not close the full transaction audit.


**Acceptance update — 2026-12-09:** Industry owner succession remediation is merged and CI-verified (PR #9, merge `401f04041198b20d794712b6e5629555b1f7ed33`; run `48325332253`: 74 Node, 9 Chromium). The remaining production transaction call sites are still open for review.


## Confirmed persistence-boundary gap — Education annual processing (2026-12-09)

The Education annual pipeline's student-level transactions do not include persistence:

- `education-annual.js::_advanceStudentYear` runs a separate coordinator transaction for each eligible student. That transaction snapshots one Character and one Education institution, applies learning and the annual marker, then flushes Education, Character, and Role notifications in `afterCommit`.
- `processAnnualEducation` runs all student transactions, optional graduations, settlement budget allocation, and school finances, then calls `EducationCommands.persist()` once outside any coordinator transaction.
- `processAnnualInstitution` also commits student-level transactions and can apply institution finances, but explicitly does not persist; its caller owns the save boundary.

Consequently, a final annual-pipeline save failure does not roll back already committed student learning, annual markers, graduations, budget allocations, or finance changes. The command reports a persistence error, but the mutated state remains in memory and may be lost on reload. Per-student rollback protects an individual student's learning apply; it does not make the complete annual operation durable or atomic.

**Classification:** P2 persistence/transaction-boundary gap. This is a confirmed contract mismatch, not a claim that the per-student snapshot is incomplete.

**Remediation required:** Define the intended unit of atomicity before changing code. The complete annual pipeline spans Education institutions, Character education/skills, Role events, settlement budget state, and school-finance owners (including Household/Industry where applicable). A safe fix must either coordinate those domains under one outer transaction with nested student transactions removed/deferred, or explicitly adopt and document durable per-stage commits with truthful partial-completion reporting. Do not merely add a second save or restore only the student and institution after the final save fails.

No production code was changed for this finding. The next implementation pass must first map the exact mutation and persistence owners of budget allocation, graduation, and school finance, then add failure-injection tests at the final save boundary.


### Remediated sub-operation: settlement Education budget allocation

`EducationCommands.receiveSettlementBudget` previously updated each institution in a loop and ignored rejected `_updateInstitution` results. A failure part-way through could leave only some institutions funded while the command still returned success. The operation now uses one `CrossDomainTransaction` participant: it snapshots the full Education institution store, checks every write, restores the full snapshot on failure, discards notifications on rollback, and flushes them only after commit.

Regression coverage is in `tests/education-settlement-budget-transaction.test.js`, using the production EducationCommands module and real transaction coordinator. It covers successful multi-institution allocation, partial update rollback, rollback failure reporting, and invalid budget rejection.

This closes the atomicity gap inside the settlement-budget sub-operation only. It does **not** close the separate annual-pipeline persistence-boundary finding above: the global annual operation still saves after student, budget, graduation, and finance stages have already committed in memory.

### Mutation-owner map and follow-up findings — Education annual pipeline (2026-12-09)

The first owner-mapping pass confirms that a single outer Education-only snapshot would be unsafe:

- **Learning/withdrawal:** the per-student transaction writes Character education/subject progress, Education enrolment/annual marker, and Role skill/event state. Deceased/missing-student cleanup calls withdrawStudent separately and writes Character education history plus Education enrolment/history.
- **Graduation:** graduateStudent grants the Role first through RoleCommands.assignRoleToCharacter, moves the student between Education roster collections, completes Character-owned graduation/history through CharacterCommands.completeEducationGraduation, caps curriculum proficiency through further CharacterCommands writes, records EducationHistory, and updates institution reputation. Its local compensation removes the granted Role and restores the Education roster if Character completion fails, but the operation is not one coordinator transaction. The curriculum cap deliberately logs and continues on individual failures. updateReputation currently ignores the Education institution update result and records reputation history regardless, a separate consistency defect to address before relying on graduation as an atomic stage.
- **Settlement budget:** receiveSettlementBudget now has its own Education-state transaction (PR #10); it does not include settlement budget ownership or the outer annual save.
- **Public school finance:** applyGovernmentFunding debits settlement wealth through SettlementCommands.updateWealth, then writes Education funding/history. If the Education write fails it attempts to credit settlement wealth back, but does not check whether that compensating credit succeeded.
- **Private school finance:** processPrivateSchoolProfit transfers wealth through HouseholdEconomy.updateHouseholdWealth, then writes Education profit/history. If the Education write fails it attempts a reverse transfer, but does not check whether that compensation succeeded. Owners may be Character-derived households or directly owned Households.
- **Persistence:** annual processing calls EducationCommands.persist() once, which delegates to saveMasterData; the transaction does not include all owners above. The single-institution entry point deliberately leaves persistence to its caller.

**Design implication:** graduation and each finance transfer need their own verified cross-domain transaction boundaries before a safe annual outer boundary can be chosen. The immediate next fixes are the ignored updateReputation write result and unchecked settlement/household compensations, with failure-injection tests. After those local operations are reliable, choose between a coordinated annual transaction and durable stage commits. Do not paper over these owners with an Education-only snapshot.

**PR #10 acceptance:** merged as 37ef7065159a076e54ebe7e87e9f31ea5d3b2caa. Workflow run 48329276875 passed both jobs: 78/78 Node tests and the Chromium browser-storage regression. The settlement budget sub-operation is now merged and verified; the annual pipeline persistence finding remains open.

 
### Graduation sub-operation: reputation/history write consistency

The first graduation mutation-owner pass found that updateReputation ignored the result of EducationState._updateInstitution and recorded EducationHistory regardless. This could create a reputation-history entry for a reputation value that was never stored. The command now checks the write result and returns failure without recording history when the institution update is rejected. Regression coverage is included in tests/education-settlement-budget-transaction.test.js. The fix is on branch p2-education-reputation-write-check pending CI. This does not make the complete graduation operation transactional.


### School finance compensation results are now verified

The public-school funding and private-school profit paths previously ignored the result of their compensating settlement/household transfer. They now check both the returned result and thrown errors. If compensation fails, the command returns compensationSucceeded=false, includes the compensation result/error, and explicitly warns that the external balance may remain changed. Successful compensation is marked separately. Failure-injection tests cover both finance paths and both compensation outcomes. This improves failure reporting but does not make the transfer and institution write atomic; a coordinator transaction with snapshots for Settlement/Household and Education remains the stronger future design.


**Acceptance update (2026-12-09):** The reputation/history write check and school-finance compensation-result checks described above were merged to main in PR #11 (`e704c16c40ad9a2916703782e5f28fd5b7e020b3`). CI run `48339201725` passed both Node and Chromium browser-storage jobs. These are local consistency/reporting improvements, not a complete cross-domain transaction. Graduation and annual-pipeline atomicity remain open.


### Graduation transaction boundary — deeper owner/API trace (2026-12-09)

The first graduation trace is now expanded beyond the initial owner list:

- RoleCommands.assignRoleToCharacter delegates to CharacterCommands profession writes and emits roleAssigned immediately after success. The role catalogue itself is not changed by an ordinary assignment.
- CharacterCommands.completeEducationGraduation performs one combined CharacterState update for the character's education enrolment marker and educationHistory entry. CharacterState.updateCharacter is a merge-write that emits its change notification immediately; it has no public transaction snapshot/restore API.
- Curriculum proficiency is then capped through repeated CharacterCommands.updateSubjectProgress calls, each a separate CharacterState merge-write and notification. A failure is logged and skipped, so a partially capped curriculum is explicitly possible.
- Education institution roster/graduates are written separately through EducationState._updateInstitution.
- EducationHistory.recordStudentGraduated can return null if its institution/character lookup fails, but graduateStudent currently does not inspect that result.
- updateReputation now returns an explicit failure when its institution write fails, but graduateStudent currently does not inspect that result either. The reputation change is therefore a non-blocking side effect today, and the caller receives no warning if it fails.
- RoleCommands notifications are immediate, and CharacterState notifications are immediate. A coordinator transaction cannot currently defer these notifications merely by wrapping the existing commands.

**Conclusion:** do not retrofit an outer transaction by snapshotting only Education and Character. A safe graduation transaction needs a batch CharacterCommands operation that atomically applies graduation + all curriculum caps, a defined way to defer Role/Character notifications until commit, and verified EducationHistory + reputation writes. Until those owner APIs exist, the current compensation remains best-effort and must surface incomplete rollback explicitly. The annual pipeline transaction design depends on resolving this smaller graduation boundary first.


### Graduation now reports history/reputation side-effect failures

graduateStudent previously ignored the result of EducationHistory.recordStudentGraduated and updateReputation. It now returns historyRecorded, reputationUpdate, and warnings. Graduation remains success when these non-core side effects fail, because the core student/Character/Role changes may already be committed and returning a generic failure would falsely imply they were rolled back. Regression tests cover both missing history/reputation writes and the successful path. Implemented on branch p2-education-graduation-outcome-reporting; CI pending. This does not resolve graduation atomicity.
