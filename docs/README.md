# Currents-V05 Documentation Index

**Last reconciled:** 2026-12-28  
**Repository audit plan:** [Repository Audit and Remediation Plan](repository-audit-action-plan.md)

This index distinguishes current project conventions, subsystem contracts, focused audit reports, and generated inventories. A subsystem document describes its documented implementation scope; it is not proof that the current application has passed browser/runtime verification.

## Project-wide documentation

- [Repository Audit and Remediation Plan](repository-audit-action-plan.md) — remediation order, priorities, acceptance criteria, safety rules, and verification standards. This is the work-order source of truth.
- [Repository Audit Findings — 2026-12-09](repository-audit-findings-2026-12-09.md) — current confirmed defects, evidence limits, withdrawn false positives, and recommended remediation order.
- [Overall Systems Audit](overall-systems-audit.md) — repository-wide findings, severity, evidence, and current corrections.
- [Maintenance Backlog](maintenance-backlog.md) — reported bugs and requests awaiting reproduction, verification, or implementation.
- [Semantic Rules](semantics.md) — cross-project data, time, dependency, presentation, audit, persistence, and rollback conventions.
- [Data Wipe Reference Policy and Rollback Contract](data-wipe-reference-policy.md) — destructive-operation scope, reference classification, closure-backed state, and failure guarantees.
- [Unified Integrity Diagnostics Contract](integrity-diagnostics-contract.md) — public report schema, current validators, historical exclusions, and repair safety policy.
- [Cross-domain Transaction Audit](cross-domain-transaction-audit.md) — transaction coordinator contract, production call-site inventory, fixes, and verification limits.
- [CSS and Visual Consistency Audit](css-styling-audit.md) — dated presentation-layer source review; findings require revalidation before implementation or closure.
- [Settlement and Crime Audit](settlement-crime-audit.md) — focused settlement/crime integration review and later integrity-coverage corrections.

## Subsystem contracts and dependency references

These documents live beside their owning subsystem. Update the relevant file whenever a remediation phase changes that subsystem's ownership, dependencies, persistence, rollback, schema, or visible behaviour.

| Subsystem | Documentation |
|---|---|
| Apprenticeship | [apprenticeship-doc.txt](../js/apprenticeship/apprenticeship-doc.txt) |
| Character, family, children, mortality | [character-doc.txt](../js/character/character-doc.txt), [Character Economy and Consolidated Wealth](../js/character/economy-README.md) |
| Economy management | [Economy Module](../js/economy/README.md), [recurring payment and employment UI](../js/economy/README.md#management-ui) |
| Core, storage, integrity, transactions | [core-docs.txt](../js/core/core-docs.txt) |
| Crime and vendettas | [crime-docs.txt](../js/crime/crime-docs.txt) |
| Culture | [culture-docs.txt](../js/culture/culture-docs.txt) |
| Disasters | [disaster-doc.txt](../js/disaster/disaster-doc.txt) |
| Education | [Education Module](../js/education/README.md), [deep reference](../js/education/education-doc.txt) |
| Government | [government-docs.txt](../js/government/government-docs.txt) |
| Households and residences | [Household Module](../js/households/README.md), [Residence Subsystem](../js/households/residences-README.md), [deep reference](../js/households/household-doc.txt) |
| Industry | [industry-doc.txt](../js/industry/industry-doc.txt) |
| Locations and movement | [location-docs.txt](../js/location/location-docs.txt) |
| Names | [Name Module](../js/names/README.md), [legacy note](../js/names/name-docs.txt) |
| Ranks | [rank-docs.txt](../js/ranks/rank-docs.txt) |
| Relationships | [Relationship Module](../js/relationships/README.md), [deep reference and history](../js/relationships/relationship-docs.txt) |
| Religion | [religion-docs.txt](../js/religion/religion-docs.txt) |
| Roles | [roles-docs.txt](../js/roles/roles-docs.txt) |
| Selectors | [selectors-docs.txt](../js/selectors/selectors-docs.txt) |
| Settlements | [settlement-docs.txt](../js/settlement/settlement-docs.txt) |

## Cross-application interchange

- [Story Organiser merge import](story-organiser-import.md) — additive-only character and family-edge import. It deliberately avoids the full-world replacement importer.

## Regression testing

- [GitHub Actions regression workflow](../.github/workflows/regression-tests.yml) — runs the Node suite and a Chromium/localStorage failure-injection suite on pushes and pull requests.
- [Data wipe, integrity, cross-tab, manager-page, Government Manager, and Events Manager browser regression](../tests/browser/data-wipe-browser.test.js) — exercises Diagnostics persistence/integrity, stale-write prevention across two tabs, eight priority manager page/tab sets, Government Manager startup, the Events Manager's Educational facet, and real save/reload round trips across the eight priority managers (PR #8, CI run 48321948575: 9/9 Chromium tests).
- [Cross-tab storage conflict tests](../tests/storage-cross-tab-conflict.test.js) — covers debounced-save blocking and explicit Reload/Keep Local resolution.
- [Production JavaScript syntax test](../tests/production-syntax.test.js) — parses all JavaScript files under `js/` so module parse failures fail CI.
- [Government Manager bootstrap contract](../tests/government-tabs.test.js) — checks storage initialisation order, result reuse, and the complete expected tab registration contract.
- [Events Manager facet contract](../tests/events-manager-contract.test.js) — checks the real Disasters renderer reference and the Educational renderer.
- [Manager page smoke contract](../tests/manager-page-smoke-contract.test.js) — checks that local script references in the priority standalone managers resolve to existing files.
- [Regression toolchain contract](../tests/toolchain-contract.test.js) — checks exact Node/Playwright versions, lockfile alignment, and CI's use of `npm ci`.
- [Economy management UI contract](../tests/economy-management-ui-contract.test.js) — checks the recurring-payment/employment management entry points, mobile styling, page load order, and culture-keyed name conventions.
- [Economy management browser regression](../tests/browser/economy-management-ui.test.js) — exercises employment creation with unknown salary, recurring schedule creation, and persistence/reload without executing the transfer.
- [Storage schema migration tests](../tests/storage-schema-migrations.test.js) — loads the production schema normalizer and storage layer to verify sequential migrations preserve existing records.
- [Government office-release page contract](../tests/office-release-page-load-contract.test.js) — checks that every standalone page loading character mortality/deletion also loads the office-release dependency before deletion commands.
- [Industry owner succession transaction tests](../tests/industry-owner-succession-transaction.test.js) — loads the production IndustryCommands module and transaction coordinator to test partial apply, rollback failure, and post-commit Household notifications (PR #9, CI run 48325332253: 74/74 Node and 9/9 Chromium tests).
- [Education settlement budget transaction tests](../tests/education-settlement-budget-transaction.test.js) — loads production EducationCommands and the coordinator to test all-or-nothing budget allocation, rollback failures, and post-commit notifications.
- [Integrity report tests](../tests/integrity-report.test.js) — covers pure report output, duplicate IDs, and cross-domain references.
- [Relationship selector contract](../tests/relationships-selector-contract.test.js) — checks shared character selection, selector/load order, readable location display, movement ownership and canonical year accessors.
- [Maintenance scheduler tests](../tests/maintenance-audit.test.js) — proves scheduled audits do not mutate or automatically repair saved worlds.
- [Disaster and Matchmaker browser regression](../tests/browser/disaster-matchmaker.test.js) — death toll consistency, victim matching by location ID, the location picker, Matchmaker locations, the Educational timeline and the description fix button.
- Node tests: `node --test tests/*.test.js`.
- Browser tests: `npm run test:browser` after `npm ci` and `npx playwright install chromium`.

## Generated and operational inventories

- [load order.txt](../load%20order.txt) — canonical `index.html` script order plus documented standalone-page sequences. Always verify a page's own script tags before changing dependencies.
- [structure.txt](../structure.txt) — generated tracked-path inventory. It is not an architecture map.

## Quarantined material

`no touch/accessor-audit.txt` is in the quarantined `no touch/` area and is not treated as active subsystem documentation. Do not edit or load it as current guidance without an explicit decision to restore that material.

## Maintenance rules

1. Keep the action plan as the work-order source of truth.
2. Update subsystem documentation in the same change as a subsystem contract or behaviour change.
3. Update the overall audit and backlog when findings change status.
4. Regenerate `structure.txt` after tracked paths are added, removed, or moved.
5. Update `load order.txt` when script tags or dependencies change.
6. State whether verification was static source inspection, automated test execution, or browser/runtime testing. Never conflate them.
7. Keep dated findings as history, but clearly mark them superseded when current source contradicts them.


**Regression toolchain:** CI uses Node `20.20.2` from `.nvmrc` and Playwright `1.65.2` from the committed npm manifest/lockfile. Browser dependencies are installed with `npm ci`; do not replace this with an unpinned global/latest install.
