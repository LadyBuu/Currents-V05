# Character Manager Button and Workflow Audit

**Date:** 2026-12-30  
**Status:** Partial verification complete. Conditional data-dependent actions remain open.  
**Primary task:** CHAR-01 in [the maintenance backlog](maintenance-backlog.md).

## Method

The Character Manager was exercised in Chromium against a seeded world containing multiple characters and a location. The audit covers all eight tabs, the shell controls, and every enabled action button rendered by the baseline fixture. Each action was clicked in an isolated browser context and had to produce a visible DOM, input, dialog, or world-data response. A separate source check confirms that rendered action names have matching tab handlers.

This is deliberately not treated as proof that controls hidden until a relationship, rank, adoption, asset, or other record exists are also verified.

## Coverage matrix

| Area | Verified | Remaining |
|---|---|---|
| Tab navigation | All eight tabs activate the matching pane, with exactly one active pane. | Keyboard navigation and narrow-screen tab overflow still need a separate pass. |
| Sidebar | Search, gender filter, filter collapse/expand, and character selection workflows. | Full location, role, life-status, relationship-status, and include-deceased filter combinations. |
| Topbar | Year update and reload persistence; random character; create modal cancel, validation and successful submit; theme menu; mobile burger; world/story export; invalid world/story import feedback; save retry after a forced failure. | Valid import round-trips and malformed-but-parseable payload validation. |
| Identity | Every enabled action button rendered in the baseline fixture; create, death, deletion, restore, religion-history row actions, literacy controls and surname-history edit/delete have dedicated browser coverage. | Conditional surname-history editing/deletion, rank assignment/edit/deprecation, and other controls that require populated history or rank data. |
| Location | Tab activation and every enabled action button rendered by the baseline fixture. | Move-history add/edit/delete and historical-location edge cases need populated movement fixtures. |
| Family | Add Biological Child selector filters candidates, cancels cleanly with Escape, and commits a valid parent-child link. Existing tests cover parent-age validation, adoption rules, and surrogacy workflows. | UI-level adoption/foster/guardian/sibling edit and end flows need dedicated populated fixtures. |
| Romance | Baseline action buttons; existing romance view/edit modals open and cancel cleanly; Matchmaker Surprise Me opens candidate cards, accept opens the relationship modal, cancellation leaves no relationship, and manual selection successfully creates one. | Breakup, relationship deletion, affair discovery/end and their persistence paths need populated relationship fixtures. |
| Friendship | Baseline action buttons; existing friendship view/edit modals open and cancel cleanly. | Friendship deletion and persistence need a populated workflow fixture. |
| Skills | Every enabled action button rendered in the baseline fixture; literacy controls have dedicated coverage. | Profession specialisation, primary-profession changes, apprenticeship and employment end/remove flows need populated fixtures. |
| Economy | Baseline action buttons; account creation, cash deposit, account closure, payment reversal and asset disposal are verified against stored records. | Asset-value form submission and full recurring-payment editing still need dedicated UI fixtures. |
| Culture mortality | A persisted character death appears in the Culture Characters deceased filter and disappears from the living filter. | Further population changes and multiple-culture edge cases. |

## Defects found and fixed

1. **Culture Characters filters reset during rerender.** The character tab unconditionally reset search, gender, status and sort state, so choosing a filter immediately lost it. Filter state now resets only when the selected culture changes.
2. **Modal submit validation escaped as an uncaught page error.** The shared modal invoked submit callbacks without catching thrown validation errors. It now catches submit exceptions, displays the message in an inline alert region, and keeps the modal open for correction. The Create Character test verifies blank-name validation followed by a successful retry.
3. **Death persistence is asynchronous.** The mortality integration test explicitly flushes pending storage before reloading, so it verifies persisted state rather than racing the save debounce.

## Automated verification

Latest verified run for commit 188b33957d46900e7902ebe097215ff109392004:

- Node regression suite: **359 passed, 0 failed**.
- Chromium browser suite: **64 passed, 0 failed**.
- The new action audit includes tab activation, sidebar controls, topbar workflows, baseline action-button smoke coverage, handler mapping, Culture mortality, Matchmaker, create-modal validation/submission, populated romance/friendship view/edit modals, Economy account/transaction/asset actions, and surname-history edit/delete with current-surname restoration.
- The Character Manager browser suite also verifies death/delete office release, restoration, religion history, literacy, overview navigation, family selector submit/cancel, adoption rules, surrogacy and bank-account deposit.

## Outstanding CHAR-01 work

CHAR-01 remains open. The next pass must seed representative data to expose controls that are not present in the baseline fixture, then verify their click, modal submit/cancel, validation, feedback and reload persistence. Priority gaps are relationship/friendship termination and deletion, affair controls, adoption and guardian workflows, rank and surname-history controls, profession/employment changes, and the remaining asset-value and recurring-payment forms.

No unverified conditional control is being counted as complete merely because its tab loaded or its baseline sibling button worked.
