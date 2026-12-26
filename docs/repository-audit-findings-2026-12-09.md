# Repository Audit Findings — 2026-12-09

**Baseline reviewed:** `main`, commit `b8628776a8e4c3cbdd8249dfcc4f2bd96f6154f8`  
**Remediation:** [PR #3](https://github.com/LadyBuu/Currents-V05/pull/3), merged into `main` as `894d512e9bb8bec90d28565465f8f31222fce695`  
**Audit type:** Static source review, repository/test inventory, and regression verification  
**Application files changed:** P1 reliability, Government Manager bootstrap, and Events Manager facet clarity remediations merged into `main`  
**Character Manager:** Deep audit remains deferred.

This report records the current findings from the 2026-12-09 repository audit. It supersedes older statements only where it explicitly says so. Static inspection, automated CI, and browser/runtime verification are separate evidence levels; this audit did not perform a fresh end-to-end browser pass across every manager.

## Executive assessment

The repository has a useful domain-oriented structure and a meaningful foundation for data-integrity work. The unified read-only integrity report, destructive-operation rollback work, transaction coordinator, and focused regression tests are valuable improvements. There is no evidence here that the project needs an architectural rewrite.

There were two P1 reliability defects on the audited `main` baseline: a production JavaScript syntax error prevented the FamilyCommands module from loading, and the storage layer detected cross-tab conflicts without preventing a pending stale save from overwriting newer data. Both were corrected in PR #3 and merged into `main`. The P2 Government Manager bootstrap correction has also been implemented and merged into `main` via PR #4.

The main quality gap is verification breadth. CI passing does not establish that every active production module parses or that every manager and tab works in a browser. One syntax error escaped the current regression suite, demonstrating that gap directly.

## Findings

### P1 — FamilyCommands module fails to parse on main

**File:** `js/character/family-commands.js`, around line 855  
**Evidence:** The object literal contains a literal backslash-n sequence between properties:

```js
removeAllReferencesTo: removeAllReferencesTo,\n        removeEdgesById: removeEdgesById,
```

This is not a JavaScript line break. It is an invalid token in the source, so the module fails during parsing and none of its exports become available. This is a module-level failure, not merely a broken individual command.

**Status:** Fixed and merged into `main` via [PR #3](https://github.com/LadyBuu/Currents-V05/pull/3), merge commit `894d512e9bb8bec90d28565465f8f31222fce695`. The malformed literal escape was replaced with a real source line break. A Node regression test parses every JavaScript file under `js/`.

**Required action:** Continue to verify FamilyCommands consumers as part of the wider Character Manager audit, which remains deferred. No further P1 remediation is outstanding.

**Verification:** GitHub Actions run [48291334013](https://github.com/LadyBuu/Currents-V05/actions/runs/48291334013) passed both Node and Chromium jobs on the final PR head. The Node suite passed 63/63 tests; the browser-storage job, including the two-tab cross-tab regression, also passed.

### P1 — Cross-tab conflict detection does not prevent stale writes

**File:** `js/core/storage.js`  
**Evidence:** The storage event path detects an external change while local state is dirty and records a conflict state/banner. However, the pending debounced save is not cancelled or blocked. The save path proceeds through `scheduleSave()`, `saveMasterData()`, and `_performSave()` without guarding against the conflict flag or verifying that the stored payload is still the version this tab originally loaded.

A tab can therefore detect that another tab has changed the world and still write its stale in-memory copy afterwards. That can overwrite newer saved data. A warning without a write barrier is a particularly decorative form of data protection.

**Status:** Fixed and merged into `main` via [PR #3](https://github.com/LadyBuu/Currents-V05/pull/3), merge commit `894d512e9bb8bec90d28565465f8f31222fce695`. Ordinary saves now compare the current stored payload with the last payload observed by this tab and refuse to overwrite a changed value. Explicit Keep Local resolution permits one deliberate overwrite; Reload adopts the latest stored value.

**Required action:** Keep the documented limitation visible: localStorage does not provide atomic compare-and-swap or a multi-writer lock, so a narrow race remains between the comparison and `setItem()`.

**Verification:** GitHub Actions run [48291334013](https://github.com/LadyBuu/Currents-V05/actions/runs/48291334013) passed both Node and Chromium jobs on the final PR head. Node tests cover pending debounced saves, conflict detection, Keep Local, and Reload. The real two-page Chromium regression passed.

### P2 — Government Manager initialisation is duplicated and its first result is ignored

**Files:** `GovernmentManager.html`; `js/tabs/government-manager-bootstrap.js`  
**Evidence:** The page calls `initializeStorage()` before loading domain modules, which is sensible for dependency order. The later bootstrap calls `initializeStorage()` and `loadMasterData()` again. The early result is not retained and checked. Since storage initialisation can return an unsuccessful result without throwing, the page can continue into domain loading; the later bootstrap repeats the work without consistently handling the original failure.

This creates duplicate hydration and an unclear startup failure boundary.

**Status:** Fixed and merged into `main` via [PR #4](https://github.com/LadyBuu/Currents-V05/pull/4), merge commit `4ec86984cf2a3074c147943bebeccd5f57f0445e`.

**Change:** `GovernmentManager.html` now captures the result of its required early `initializeStorage()` call. `government-manager-bootstrap.js` reuses that result, stops visibly if it is unsuccessful, and no longer calls `loadMasterData()` a second time. It also fails visibly if the Government domain bootstrap is missing or reports an unsuccessful result.

**Verification:** GitHub Actions run [48294353020](https://github.com/LadyBuu/Currents-V05/actions/runs/48294353020) passed both jobs: 64/64 Node tests and 6/6 Chromium browser tests. The browser suite exercised the real Government Manager page, all five tab routes, and corrupt-world startup handling.

### P2 — Events Manager has stale and malformed explanatory comments

**File:** `EventsManager.html`, around lines 2430–2460  
**Evidence:** A comment claims that `events-disasters-tab.js` does not exist, but the implemented file is `js/tabs/events-disaster-tab.js` (singular), is included by the page, and the bootstrap lists the disasters facet as implemented. The same region contains nested HTML comments. HTML comments do not nest, so an inner closing marker terminates the outer comment early and leaves some explanatory text outside the intended comment.

**Status:** Fixed and merged into `main` via [PR #5](https://github.com/LadyBuu/Currents-V05/pull/5), merge commit `456e2b08ce51cc6a4295b50d7dfe12d554161803`.

**Change:** Updated the facet count, documented the actual singular `events-disaster-tab.js` renderer, and removed the nested/obsolete future-facet comment block.

**Verification:** GitHub Actions run [48295320194](https://github.com/LadyBuu/Currents-V05/actions/runs/48295320194) passed both jobs: 66/66 Node tests and 7/7 Chromium browser tests.

### P2 — Educational facet is registered but has no renderer

**Files:** `js/tabs/events-manager-bootstrap.js` and Events Manager tab wiring  
**Evidence:** The `educational` tab ID is in the known tab set, but there is no corresponding renderer. The bootstrap routes it to the `no-renderer` empty state. This is an unfinished Events Manager facet, not evidence that the separate Education Manager is missing.

**Status:** Scope decision implemented and merged into `main` via [PR #5](https://github.com/LadyBuu/Currents-V05/pull/5), merge commit `456e2b08ce51cc6a4295b50d7dfe12d554161803`. The aggregate Educational timeline remains deferred, but the catalogued tab stays selectable with an explicit unavailable state.

**Change:** Added a facet-specific empty state explaining that enrollment, graduation, and apprenticeship history are not yet combined into an Events timeline. The query stub returns the same explicit unavailability reason. Existing Education and Apprenticeship records are not modified.

**Verification:** GitHub Actions run [48295320194](https://github.com/LadyBuu/Currents-V05/actions/runs/48295320194) passed both jobs: 66/66 Node tests and 7/7 Chromium browser tests. The browser test selects Educational in the real Events Manager page and checks the explicit message without page errors.

### P2 — Production syntax and browser coverage are too narrow

**Evidence:**
- The repository has no `package.json` or committed lockfile.
- The CI workflow runs the Node regression suite and a focused Chromium suite, but it does not syntax-parse every active production JavaScript file.
- Playwright is installed dynamically by the workflow rather than being pinned through a committed dependency manifest/lockfile.
- The Government tab test checks source-level tab IDs/registration patterns; it does not open the page and activate every tab.
- The existing browser tests focus on Diagnostics, data wipe, storage persistence, rollback, and reload behaviour. They do not constitute an end-to-end smoke suite for every manager entry point.
- The FamilyCommands syntax error on main escaped CI.

**Status:** Partially remediated and merged via [PR #6](https://github.com/LadyBuu/Currents-V05/pull/6), merge commit `c5c41170ff69b9303c372716d03e4ec04cb08ac6`. PR #3 added repository-wide production syntax parsing. PR #6 adds real Chromium startup and full tab-activation coverage for Household, Culture, Religion, Location, Settlement, Education, Role, and Data Manager pages; Government and Events already have dedicated browser coverage. The first run exposed a Location Manager empty-world bug that deleted its tab panes; the branch preserves those panes and adds a focused regression. GitHub Actions run [48297438024](https://github.com/LadyBuu/Currents-V05/actions/runs/48297438024) passed 68/68 Node tests and 8/8 Chromium browser tests. Branch `p2-pin-test-dependencies` now pins Node 20.20.2 and Playwright 1.65.2 with a committed package manifest and lockfile; its CI verification is pending. The deferred Character Manager smoke pass remains open.

**Remaining required action:**
1. Pin test dependencies and browser versions using a committed package manifest and lockfile, or document and enforce an equally reproducible dependency mechanism.
2. Run the new priority-manager smoke suite in CI and resolve any real startup/tab activation failures it exposes.
3. Extend the browser matrix to remaining standalone pages after the deferred Character Manager audit is scheduled.
4. Add save/reload checks for the managers whose workflows persist domain data; do not treat tab activation alone as proof of data correctness.
5. Keep source-registration tests as useful fast checks, but do not treat them as substitutes for browser behaviour.

### P2 — Audit documentation and backlog status have drifted

**Files:** `docs/repository-audit-action-plan.md`, `docs/maintenance-backlog.md`  
**Evidence:** The action plan describes Phase 2's broad implementation as complete with remaining limitations, while the backlog heading still labels Phase 2 as in progress. The backlog also retains historical reports whose current status is not established by their original descriptions.

**Status:** Confirmed documentation inconsistency.

**Required action:** Reconcile the phase label and retain historical reports with explicit current evidence/status rather than deleting them merely because a corresponding file exists.

### P2 — Historical Crime and Education tab reports need more precise classification

**Evidence:**
- The Crime tab report in the backlog describes a click failure. Current source contains the Crime tab module and registration/wiring. That is evidence of source presence, not proof that browser activation and rendering work.
- The Education tab report is ambiguous. The separate Education Manager has its own page, bootstrap, and tab modules. The Events Manager's `educational` facet is a distinct deferred timeline, now explicitly labelled unavailable.
- The Government tab test is static and cannot establish the complete browser lifecycle.

**Status:** Historical Crime and Education Manager reports remain unverified at runtime. The Events educational facet is separately tracked as a deferred timeline with an explicit unavailable state.

**Required action:** Reproduce the original reported behaviour in the relevant page and add browser activation/rendering tests. Clarify the backlog wording so “Education Manager” and “Events educational facet” cannot be confused.

## False positives withdrawn from the initial review

The initial scan appeared to show missing `js/tabs/location-tab.js` references and duplicate script includes in `GENERIC_sidebar.html` and `ReligionManager.html`. Follow-up inspection showed those occurrences were in comments or explanatory text, not active script tags. These are **not current findings** and must not be added to the defect backlog.

## Existing strengths worth preserving

- Domain separation and explicit state/command boundaries provide a sound basis for further maintenance.
- The unified integrity report is read-only and distinguishes integrity findings from completeness prompts.
- Data-wipe rollback and reference classification have meaningful Node and Chromium regression coverage.
- The cross-domain transaction coordinator has explicit rollback behaviour and tests for avoiding compensating persistence after an incomplete rollback.
- Historical snapshots and reusable definitions are treated differently from live foreign-key references in the integrity and wipe policies.

Do not destabilise these safeguards while addressing the current findings.

## Recommended order of work

1. **P1:** Fix FamilyCommands parsing and add repository-wide production syntax checking.
2. **P1:** Fix cross-tab stale-write protection and add a multi-page/debounce conflict regression.
3. **P2:** Correct Government Manager initialisation and add browser startup failure tests.
4. **P2:** Correct Events Manager comments and explicitly label the deferred Educational timeline as unavailable.
5. **P2:** Expand browser smoke coverage across manager pages and tab activation.
6. **P2:** Pin CI dependencies for reproducible test runs.
7. **P2:** Reconcile the action plan and maintenance backlog against this report.
8. **P3:** Continue the existing CSS ownership, presentation-layer, accessibility, and performance work only after the reliability issues are contained.

## Scope and next audit areas

The review covered repository structure, CI/test inventory, the current FamilyCommands and storage paths, Government Manager initialisation, Events Manager tab wiring, and relevant documentation. It was not a complete line-by-line audit of all 416 JavaScript files or a browser test of every manager.

Further targeted review should cover production callers of the cross-domain transaction coordinator, manager bootstrap/tab lifecycles, remaining cross-domain workflows, CSS ownership, and the open historical backlog items. The deeper Character Manager audit remains deferred as previously agreed.


## P1 remediation update — 2026-12-09

PR #3 contains both P1 fixes and the regression coverage requested by this audit:

- FamilyCommands export syntax corrected.
- Storage saves use optimistic compare-before-write against the last payload observed by the current tab.
- An ordinary/debounced save cannot overwrite a different stored payload. The conflict remains visible until the user chooses Reload or Keep Local.
- Keep Local is an explicit one-write override; Reload adopts the current stored payload and refreshes the comparison baseline.
- Added a Node test for all JavaScript files under `js/`, plus focused Node tests for cross-tab conflict handling.
- Added a real-browser test using two tabs in one Chromium browser context to verify the stale tab cannot silently overwrite the newer tab's save and that explicit Keep Local behaves as chosen.

The first PR CI run passed all 63 Node tests, including the repository-wide syntax test and two storage-conflict tests. That run preceded the addition of the real-browser cross-tab case. The final PR head must pass its own Node and browser jobs before merge. The optimistic guard is not an atomic multi-writer lock; this limitation is intentional and documented.



## P1 remediation acceptance — 2026-12-09

PR #3 was merged into `main` as `894d512e9bb8bec90d28565465f8f31222fce695`. GitHub Actions run [48291334013](https://github.com/LadyBuu/Currents-V05/actions/runs/48291334013) passed both Node and Chromium jobs on the final PR head. The Node suite passed 63/63 tests. The browser-storage suite, including the real two-tab stale-write regression, passed. The localStorage compare-before-write limitation remains documented: it is not an atomic multi-writer lock.

## P2 Government Manager bootstrap remediation — 2026-12-09

PR #4 was merged into `main` as `4ec86984cf2a3074c147943bebeccd5f57f0445e`. The page captures the early storage result before domain state scripts load; the page bootstrap consumes that result rather than reloading the same world. Failed/corrupt storage now stops startup with a visible message. GitHub Actions run [48294353020](https://github.com/LadyBuu/Currents-V05/actions/runs/48294353020) passed 64/64 Node tests and 6/6 Chromium browser tests, including all five Government tab routes and corrupt-world startup.


## P2 Events Manager facet clarity remediation — accepted 2026-12-09

PR #5 was merged into `main` as `456e2b08ce51cc6a4295b50d7dfe12d554161803`. GitHub Actions run [48295320194](https://github.com/LadyBuu/Currents-V05/actions/runs/48295320194) passed both jobs: 66/66 Node tests and 7/7 Chromium browser tests.

- Corrected the stale claim that the Disasters renderer is missing; the page loads `events-disaster-tab.js`.
- Removed the nested HTML comments that could expose stray explanatory text.
- Kept the Educational facet in the catalog but made the scope decision explicit: its aggregate enrollment/graduation/apprenticeship timeline is deferred, and the tab now explains that it is unavailable in this build.
- Updated the EventsQueries stub to return the same specific reason.
- Added Node contract tests and a real-page Chromium test for selecting Educational without page errors.


## P2 priority manager browser smoke coverage — accepted 2026-12-09

PR #6 was merged into `main` as `c5c41170ff69b9303c372716d03e4ec04cb08ac6`. GitHub Actions run [48297438024](https://github.com/LadyBuu/Currents-V05/actions/runs/48297438024) passed 68/68 Node tests and 8/8 Chromium browser tests.

- Added a Node contract test that checks every local JavaScript `src` in the priority manager pages resolves to a tracked file.
- Added a Chromium smoke suite that opens Household, Culture, Religion, Location, Settlement, Education, Role, and Data Manager pages, checks their exact tab sets, activates every tab, and checks for uncaught page errors and failed local script responses.
- Government and Events Manager already have dedicated page/tab browser regressions. Diagnostics has its own real-page persistence/integrity tests.
- The smoke suite exposed and fixed Location Manager's empty-world pane deletion bug. Its five tabs now remain navigable when no locations exist.
- Character Manager remains deliberately excluded from this pass, consistent with the deferred deeper audit.
- Dependency pinning is now merged via PR #7; shared save/reload round-trip coverage is merged via PR #8; domain-specific form/command persistence checks and the deferred Character Manager audit remain open.


## P2 regression toolchain reproducibility — accepted 2026-12-09

PR #7 is merged into `main` as `52f642ce66b983163a8c7debf90e02f763d433d2`. GitHub Actions run [48298391087](https://github.com/LadyBuu/Currents-V05/actions/runs/48298391087) passed both Node and Chromium jobs. Node `20.20.2`, Playwright `1.65.2`, matching `playwright-core`, the npm manifest/lockfile, strict engine enforcement, and `npm ci` are now committed. `tests/toolchain-contract.test.js` prevents unpinned workflow drift.

- Added `package.json` and `package-lock.json` with exact Playwright `1.65.2` and matching `playwright-core`.
- Added `.nvmrc` for Node `20.20.2` and `.npmrc` with strict engine enforcement.
- Updated CI to use the version file, `npm ci`, and the lockfile-installed Playwright CLI. Removed dynamic `npm init` and unpinned `npm install --no-save playwright`.
- Added a Node contract test to prevent dependency/workflow drift.


## P2 priority manager save/reload smoke — in progress 2026-12-09

Branch `p2-manager-save-reload-smoke` adds a Chromium round-trip check across Household, Culture, Religion, Location, Settlement, Education, Role, and Data Manager. It saves a controlled current-year change through the production storage API, reloads the real page, and checks that the saved value is restored without uncaught page errors. CI is pending. This tests shared storage/bootstrap wiring, not every domain-specific form or command. Character Manager remains deferred.


## P2 priority manager save/reload coverage — accepted 2026-12-09

PR #8 merged into `main` as `2dad000977cc03bb5f54f3dcc1ab2434f47f6865`. CI run [48321948575](https://github.com/LadyBuu/Currents-V05/actions/runs/48321948575) passed 70/70 Node tests and 9/9 Chromium tests. The browser suite verifies real storage save/reload round trips on Household, Culture, Religion, Location, Settlement, Education, Role, and Data Manager. This is shared storage/bootstrap verification, not full domain-specific CRUD coverage. Character Manager remains deferred.


## P2 Industry owner succession transaction defects — confirmed 2026-12-09

The production `IndustryCommands.resolveOwnerDeath` participant did not check whether each `_updateEnterprise` call succeeded, and its rollback ignored rejected enterprise restores. This allowed partial succession to be treated as committed or a failed restore to be reported as successful. The sale-to-Household participant also deferred its mutation without an `afterCommit` notification and snapshotted only wealth rather than the complete Household record.

The focused correction and production-module regression harness are merged via PR #9 as `401f04041198b20d794712b6e5629555b1f7ed33`. CI run [48325332253](https://github.com/LadyBuu/Currents-V05/actions/runs/48325332253) passed 74/74 Node and 9/9 Chromium tests. The harness uses the real transaction coordinator and IndustryCommands module to cover partial apply failure, rollback failure, Household notification timing, and complete Household restoration. This closes only the owner-succession path; the broader 16-call-site participant audit remains open.
