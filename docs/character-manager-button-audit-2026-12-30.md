# Character Manager Button and Workflow Audit

**Date:** 2026-12-30  
**Status:** Expanded workflow verification and targeted fixes committed; Node regression tests pass. Final Chromium verification is running against the latest family and location regressions.  
**Primary task:** CHAR-01 in [the maintenance backlog](maintenance-backlog.md).

## Method

The Character Manager was exercised in Chromium against a seeded world containing multiple characters and a location. The audit covers all eight tabs, the shell controls, and every enabled action button instance rendered by the baseline fixture. Each individual button was clicked in an isolated browser context and had to produce a visible DOM, input, dialog, or world-data response. A separate source check confirms that rendered action names have matching tab handlers.

This is deliberately not treated as proof that controls hidden until a relationship, rank, adoption, asset, or other record exists are also verified.

## Coverage matrix

| Area | Verified | Remaining |
|---|---|---|
| Tab navigation | All eight tabs activate the matching pane, with exactly one active pane. | Arrow, Home and End keyboard navigation is implemented and covered at a 320px viewport; narrow-screen horizontal overflow is covered. Final Chromium confirmation is pending. |
| Sidebar | Search, gender, location, life-status, relationship-status and include-deceased filters; filter collapse/expand and character selection. | Populated role filtering is now covered. Combined-filter reload now waits for the application bootstrap after navigation commit. |
| Topbar | Year update and reload persistence; random character; create modal cancel, validation and successful submit; theme menu; mobile burger; world export; invalid world import feedback; save retry after a forced failure. | Valid world export/import round-trip and malformed-but-parseable world payload validation are covered. Story Organiser interoperability is explicitly deferred to INTEROP-01 and is not part of CHAR-01. |
| Identity | Every enabled action button rendered in the baseline fixture; create, death, deletion, restore, religion-history row actions, literacy controls and surname-history edit/delete have dedicated browser coverage. | Other controls that require populated history or rank data, including less common rank-definition and rank-inheritance edge cases. |
| Location | Movement history editing now has a seeded UI regression test. The test exposed a missing destination-options helper in the edit modal, which has been restored; corrected year and note are checked after reload. | Movement history editing and deletion-cancellation coverage are now present; final Chromium confirmation is pending. Less common historical-location edge cases remain. |
| Family | Biological child, foster child, ward, foster parent, guardian, biological sibling, adoptive parent and adoptive sibling workflows have seeded browser fixtures. Foster/ward rows use parent-edge removal rather than adoption termination. Foster-parent/guardian rows expose end actions with the correct parent/child edge IDs, including removal initiated from the child's view. A browser regression checks both directions. | Adoption metadata editing now has a seeded UI regression covering type, status, start year, end year and notes, including reload persistence. A dedicated regression now edits foster metadata from both the child-side and parent-side family views and checks reload persistence. Final Chromium confirmation is pending; broader reload-persistence and less common metadata combinations remain outside this pass. |
| Romance | Baseline action buttons; existing romance view/edit modals open and cancel cleanly; Matchmaker Surprise Me opens candidate cards, accept opens the relationship modal, cancellation leaves no relationship, and manual selection successfully creates one. | Breakup, relationship deletion, affair discovery and ending are exercised. An additional regression now covers editing an ended affair's end year and verifying persistence after reload; its Chromium run is pending. Other reload-persistence and less common relationship-type edge cases still need a separate pass. |
| Friendship | Existing friendship view/edit and populated deletion cancellation, confirmation and reload persistence. | Less common friendship metadata and relationship-type edge cases. |
| Skills | Profession skill-level changes, primary-profession selection, specialisation add, employment end/remove, trait add/remove and apprenticeship selector/teaching-eligibility guard have browser fixtures. | Successful apprenticeship creation and skill progression are now covered through the creation modal and domain command; unusual trait persistence cases remain. |
| Economy | Account creation/deposit/closure, payment reversal, asset valuation update and disposal; recurring schedule create/edit/pause/resume and persistence have UI fixtures. | Additional recurring transfer counterparty and bank-account combinations. |
| Culture mortality | A persisted character death appears in the Culture Characters deceased filter and disappears from the living filter. | Further population changes and multiple-culture edge cases. |

## Defects found and fixed

4. **Movement edit modal could not open.** `openEditMoveModal` called `_getDestinationOptions`, but the helper was absent from `modals-moves.js`. The helper now adapts canonical Location place records into the modal's option shape, allowing the edit form to open and preserving the existing command/persistence path.

1. **Culture Characters filters reset during rerender.** The character tab unconditionally reset search, gender, status and sort state, so choosing a filter immediately lost it. Filter state now resets only when the selected culture changes.
2. **Modal submit validation escaped as an uncaught page error.** The shared modal invoked submit callbacks without catching thrown validation errors. It now catches submit exceptions, displays the message in an inline alert region, and keeps the modal open for correction. The Create Character test verifies blank-name validation followed by a successful retry.
3. **Death persistence is asynchronous.** The mortality integration test explicitly flushes pending storage before reloading, so it verifies persisted state rather than racing the save debounce.

## Automated verification

The expanded tests below are committed on `main`. The latest Node regression run passed; Chromium verification of the collapsed-section fixes and foster metadata editor is in progress.

- Node regression suite: **359 passed, 0 failed**.
- Chromium browser suite: **69 passed, 0 failed**.
- The new action audit includes tab activation, sidebar controls, topbar workflows, baseline action-button smoke coverage, handler mapping, Culture mortality, Matchmaker, create-modal validation/submission, populated romance/friendship view/edit modals, Economy account/transaction/asset actions, rank assignment edit/activation/deprecation/removal, profession/employment workflows, affair discovery/end, breakup/deletion, adoption edit/end, and surname-history edit/delete with current-surname restoration.
- The Character Manager browser suite also verifies death/delete office release, restoration, religion history, literacy, overview navigation, family selector submit/cancel, adoption rules, surrogacy and bank-account deposit. Story Organiser round-trip testing is skipped and deferred to INTEROP-01.

## Expanded verification added

- Populated role filter: a character with a profession is isolated by the sidebar role selector and cleared back to the full list.
- Valid world and Story Organiser export/import round-trips, plus parseable-but-invalid payload rejection without changing the seeded character count.
- Successful apprenticeship creation from the modal and recorded skill progression through `ApprenticeshipCommands`.

- Romance: edit an ended affair's end year, save, flush, reload and verify the corrected year (Chromium regression pending).
- Location: cancel move-history deletion and verify the record remains untouched.\n- Family: edit adoption type, status, year, end year and notes, then verify after reload.
- Family: foster child, ward, foster parent, guardian, biological sibling, adoptive parent and adoptive sibling creation, including adoption metadata; correct end-action wiring for foster and guardianship relationships on both parent and child views, including direction-aware edge identifiers.
- Movement: edit a seeded move through the Location tab and verify the edited record after reload.
- Skills: trait add/remove and apprenticeship selector/eligibility guard.
- Economy: asset valuation update; recurring payment edit, pause and resume.
- Sidebar: location, life-status, relationship-status and include-deceased filter combinations.
- Tabs: ArrowLeft/ArrowRight, Home and End activation plus horizontal overflow at a 320px viewport.

## Remaining CHAR-01 scope

CHAR-01 is not being closed until the expanded Chromium suite is green. Final Chromium confirmation of the collapsed-section move/foster action checks and bidirectional foster metadata editor is pending. The valid world import, malformed world payload, populated role-filter and apprenticeship progression cases are also included in the suite. Story Organiser is excluded from CHAR-01 and deferred. Broader unusual metadata combinations and a full reload-persistence sweep remain outside this pass. No control is counted complete merely because its tab loaded or its baseline button responded.
