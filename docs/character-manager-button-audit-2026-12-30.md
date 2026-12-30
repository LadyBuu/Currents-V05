# Character Manager Button and Workflow Audit

**Date:** 2026-12-30  
**Status:** CHAR-01 complete. All in-scope Node and Chromium regression tests pass.  
**Primary task:** CHAR-01 in [the maintenance backlog](maintenance-backlog.md).

## Scope and method

The Character Manager was exercised in Chromium against seeded world data. Verification covered all eight tabs, the shell controls, baseline rendered action buttons, and seeded workflows for records that must exist before their actions become available. Source checks also verified that rendered action names have matching delegated handlers.

This audit does not claim that every possible domain-data combination has been exhaustively tested. It does confirm the listed actions and workflows through their actual UI paths, including validation, cancellation, persistence, and reload checks where specified.

Story Organiser export/import is deliberately excluded from CHAR-01 and remains deferred to INTEROP-01.

## Coverage

| Area | Verified workflows |
|---|---|
| Tabs and navigation | All eight tabs activate their matching panes. ArrowLeft/ArrowRight, Home and End navigation and narrow-screen overflow are covered at a 320px viewport. |
| Sidebar | Search; gender, location, life-status, relationship-status, deceased and populated role filters; filter collapse/expand; character selection; combined-filter behaviour. |
| Topbar and world data | Year update and reload persistence; random character; create modal validation, cancellation and successful submit; theme menu; mobile burger; world export; valid world export/import round-trip; invalid and malformed-but-parseable import feedback without mutating seeded world data; save retry after a forced failure. |
| Identity and lifecycle | Baseline action-button smoke coverage; character creation, death, deletion and restoration; office release on death/deletion; surname-history edit/delete and current-surname restoration; religion-history row actions; literacy controls. |
| Location | Movement-history editing and persistence after reload; move-history deletion cancellation leaves the record untouched. |
| Family | Foster child, ward, foster parent and guardian creation with metadata; biological and adoptive sibling workflows; foster/guardian end actions from both family directions with correct parent/child edge IDs; adoption metadata edit across type, status, start year, end year and notes; foster metadata edit from both child-side and parent-side views with reload persistence; family selector cancellation and submit; parent-age rules. |
| Romance and friendship | Existing romance/friendship view and edit modals; Matchmaker candidate flow, acceptance, cancellation and manual creation; affair discovery and ending; ended-affair end-year editing with reload persistence; breakup and permanent deletion cancellation/confirmation; friendship deletion cancellation, confirmation and persisted removal. |
| Skills and employment | Profession skill-level changes, primary-profession selection, specialisation add, employment end/remove, trait add/remove; apprenticeship selector and teaching-eligibility guard; successful apprenticeship creation and skill progression. |
| Economy | Account creation, deposit, closure and payment reversal; asset valuation update and disposal; recurring schedule create/edit/pause/resume and persistence. |
| Culture integration | Character death updates the Culture Characters living/deceased filters. |

## Defects found and fixed

- **Movement edit modal could not open.** `openEditMoveModal` called a missing destination-options helper. The helper now adapts canonical Location place records into the modal's option shape.
- **Culture Characters filters reset during rerender.** Filter state now resets only when the selected culture changes.
- **Modal submit validation escaped as an uncaught page error.** Shared modal submission now catches thrown validation errors, displays an inline alert and keeps the modal open for correction.
- **Family action dispatch could retain an earlier selected-character context.** The active character is resolved when a Family action is clicked.
- **Foster/guardian parent picker rows were malformed and nested.** A string-concatenation terminator caused clicks on one candidate to select a nested neighbouring row. The picker markup is now correctly concatenated, and the regression asserts that the chosen candidate and saved adopter ID match.
- **Foster and guardian relationships lacked complete end/edit paths.** Both family directions now expose the appropriate parent-edge removal and relationship-details editing actions.
- **Movement regression initially targeted an ambiguous tab selector.** The browser test now targets the Character Manager's Location tab directly.

## Automated verification

Latest successful GitHub Actions run: [JavaScript regression tests](https://github.com/LadyBuu/Currents-V05/actions/runs/52755231126). The Pages build also passed for the same commit.

- Node regression suite: **366 passed, 0 failed, 0 skipped**.
- Chromium browser suite: **85 tests, 84 passed, 0 failed, 1 skipped**.
- The single skipped browser test is the Story Organiser export/import round-trip, explicitly deferred to INTEROP-01 and outside CHAR-01.
- The browser suite includes the foster/guardian picker selection and relationship projection regression, bidirectional foster metadata editing, movement-history editing, and the remaining seeded workflows listed above.

## Closeout

**CHAR-01 acceptance is met.** All eight tabs, baseline rendered action buttons, and the seeded workflows in scope have passed the automated regression suite. Validation, cancellation, relationship direction, and reload persistence are covered in the listed workflows. No outstanding CHAR-01 blocker remains.

Story Organiser remains untouched and excluded. Broader unusual metadata combinations and a complete exhaustive reload-persistence sweep are separate future work, not blockers to CHAR-01.
