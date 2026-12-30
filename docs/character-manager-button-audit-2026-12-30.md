# Character Manager Button and Workflow Audit

**Date:** 2026-12-30  
**Status:** Expanded workflow verification in progress; final Chromium run is pending.  
**Primary task:** CHAR-01 in [the maintenance backlog](maintenance-backlog.md).

## Method

The Character Manager was exercised in Chromium against a seeded world containing multiple characters and a location. The audit covers all eight tabs, the shell controls, and every enabled action button instance rendered by the baseline fixture. Each individual button was clicked in an isolated browser context and had to produce a visible DOM, input, dialog, or world-data response. A separate source check confirms that rendered action names have matching tab handlers.

This is deliberately not treated as proof that controls hidden until a relationship, rank, adoption, asset, or other record exists are also verified.

## Coverage matrix

| Area | Verified | Remaining |
|---|---|---|
| Tab navigation | All eight tabs activate the matching pane, with exactly one active pane. | Keyboard navigation and narrow-screen tab overflow still need a separate pass. |
| Sidebar | Search, gender, location, life-status, relationship-status and include-deceased filters; filter collapse/expand and character selection. | Role-filter combinations still need a populated role fixture; one reload in the combined filter test was intermittently timing out and has been changed to wait for DOM readiness. |
| Topbar | Year update and reload persistence; random character; create modal cancel, validation and successful submit; theme menu; mobile burger; world/story export; invalid world/story import feedback; save retry after a forced failure. | Valid import round-trips and malformed-but-parseable payload validation. |
| Identity | Every enabled action button rendered in the baseline fixture; create, death, deletion, restore, religion-history row actions, literacy controls and surname-history edit/delete have dedicated browser coverage. | Other controls that require populated history or rank data, including less common rank-definition and rank-inheritance edge cases. |
| Location | Movement history is seeded and the edit form is exercised against a persisted record; the edit test checks the corrected year and note after reload. | Final browser confirmation is pending; historical-location edge cases and delete cancellation remain separate cases. |
| Family | Biological child, foster child, ward, foster parent, guardian, biological sibling, adoptive parent and adoptive sibling workflows have seeded browser fixtures. Friendship deletion is also covered. A mismatched biological-sibling modal function name was found and corrected. | Final browser confirmation is pending; edit/end variants for foster and guardian records need separate review. |
| Romance | Baseline action buttons; existing romance view/edit modals open and cancel cleanly; Matchmaker Surprise Me opens candidate cards, accept opens the relationship modal, cancellation leaves no relationship, and manual selection successfully creates one. | Breakup, relationship deletion, affair discovery and ending are now exercised. Reload-persistence and less common relationship-type edge cases still need a separate pass. |
| Friendship | Existing friendship view/edit and populated deletion cancellation, confirmation and reload persistence. | Less common friendship metadata and relationship-type edge cases. |
| Skills | Profession skill-level changes, primary-profession selection, specialisation add, employment end/remove, trait add/remove and apprenticeship selector/teaching-eligibility guard have browser fixtures. | Full successful apprenticeship creation/progression and unusual trait persistence cases. |
| Economy | Account creation/deposit/closure, payment reversal, asset valuation update and disposal; recurring schedule create/edit/pause/resume and persistence have UI fixtures. | Additional recurring transfer counterparty and bank-account combinations. |
| Culture mortality | A persisted character death appears in the Culture Characters deceased filter and disappears from the living filter. | Further population changes and multiple-culture edge cases. |

## Defects found and fixed

1. **Culture Characters filters reset during rerender.** The character tab unconditionally reset search, gender, status and sort state, so choosing a filter immediately lost it. Filter state now resets only when the selected culture changes.
2. **Modal submit validation escaped as an uncaught page error.** The shared modal invoked submit callbacks without catching thrown validation errors. It now catches submit exceptions, displays the message in an inline alert region, and keeps the modal open for correction. The Create Character test verifies blank-name validation followed by a successful retry.
3. **Death persistence is asynchronous.** The mortality integration test explicitly flushes pending storage before reloading, so it verifies persisted state rather than racing the save debounce.

## Automated verification

Latest fully green baseline remains commit 7a4e23682e28dd58e6cab2bf9906efd87f0bcd89. The expanded tests below are committed on `main`; the newest Chromium run is still in progress.

- Node regression suite: **359 passed, 0 failed**.
- Chromium browser suite: **69 passed, 0 failed**.
- The new action audit includes tab activation, sidebar controls, topbar workflows, baseline action-button smoke coverage, handler mapping, Culture mortality, Matchmaker, create-modal validation/submission, populated romance/friendship view/edit modals, Economy account/transaction/asset actions, rank assignment edit/activation/deprecation/removal, profession/employment workflows, affair discovery/end, breakup/deletion, adoption edit/end, and surname-history edit/delete with current-surname restoration.
- The Character Manager browser suite also verifies death/delete office release, restoration, religion history, literacy, overview navigation, family selector submit/cancel, adoption rules, surrogacy and bank-account deposit.

## Expanded verification added

- Friendship deletion: cancel, confirm, flush, reload and verify removal.
- Family: foster child, ward, foster parent, guardian, biological sibling, adoptive parent and adoptive sibling creation, including adoption metadata.
- Movement: edit a seeded move through the Location tab and verify the edited record after reload.
- Skills: trait add/remove and apprenticeship selector/eligibility guard.
- Economy: asset valuation update; recurring payment edit, pause and resume.
- Sidebar: location, life-status, relationship-status and include-deceased filter combinations.

## Remaining CHAR-01 scope

CHAR-01 is not being closed until the expanded Chromium suite is green. Valid world/story import round-trips, malformed-but-parseable payload validation, complete role-filter combinations, successful apprenticeship creation/progression, and a broader reload-persistence sweep remain to be verified. No control is counted complete merely because its tab loaded or its baseline button responded.
