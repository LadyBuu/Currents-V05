# Currents-V05 Documentation

**Last reconciled:** 2027-01-02

This is the single entry point for repository documentation. All maintained documentation, subsystem references, operational inventories and quarantined historical notes live under `docs/`. Source code remains in its owning `js/` directories; this move changes documentation locations, not runtime module paths.

## Start here

- [Repository audit and remediation plan](repository-audit-action-plan.md): current work-order source of truth, priorities and acceptance criteria.
- [ANNUAL-01 Gate C historical read-model audit](annual-01-gate-c-historical-read-model-audit-2027-01-02.md): implementation closeout, verified historical-read contracts and explicitly deferred dependencies.
- [Repository audit findings](repository-audit-findings-2026-12-09.md): dated findings and evidence limits. Treat dated findings as history where newer source or audits supersede them.
- [Overall systems audit](overall-systems-audit.md): cross-repository architecture and risk review.
- [Maintenance backlog](maintenance-backlog.md): active, unresolved and decision-required work only.
- [Manual configuration and feature-gap audit](manual-configuration-audit-2026-12-29.md): whole-app review of manually configurable data, missing editors and separate implementation gaps.
- [Semantic rules](semantics.md): shared data, time, dependency, persistence and rollback conventions.
- [Manager shell standard](manager-shell-standard.md): common manager header, toolbar, tabs and responsive behaviour.

## Project-wide contracts and audits

- [Cross-application interoperability plan](cross-app-interoperability-plan.md)
- [Cross-domain transaction audit](cross-domain-transaction-audit.md)
- [CSS and visual consistency audit](css-styling-audit.md)
- [Data wipe reference policy and rollback contract](data-wipe-reference-policy.md)
- [Unified integrity diagnostics contract](integrity-diagnostics-contract.md)
- [Character Manager styling reference](character-manager-styling.md)
- [Culture Manager audit](culture-manager-audit.md)
- [Government Manager audit](government-manager-audit.md)
- [Location Manager audit](location-manager-audit.md)
- [Religion Manager audit](religion-manager-audit.md)
- [Settlement and crime audit](settlement-crime-audit.md)

## Dated audits and design records

These documents preserve dated investigations, implementation designs and evidence limits. They are not all current work orders; use the [maintenance backlog](maintenance-backlog.md) for active priorities and check each document's date and status before relying on its findings.

### Historical snapshots and annual processing
- [Repository-wide historical snapshot audit](repository-wide-historical-snapshot-audit-2026-12-30.md)
- [Historical snapshot and reprocessing architecture](historical-snapshot-and-reprocessing-architecture-2026-12-30.md)
- [Annual Processing workflow audit](annual-processing-workflow-audit-2026-12-30.md)
- [Annual Processing snapshot audit](annual-processing-snapshot-audit-2026-12-31.md)
- [Character mortality and age audit](historical-character-mortality-and-age-audit-2026-12-30.md)
- [Character life-event compatibility audit](character-life-event-compatibility-audit-2027-01-01.md)
- [Gate B household and residence continuity](annual-01-gate-b-household-residence-continuity.md)
- [Gate B residence occupancy continuity](annual-01-gate-b-residence-occupancy-continuity.md)
- [Gate B household heirs](annual-01-gate-b-historical-household-heirs.md)
- [Gate B enterprise owner succession](annual-01-gate-b-enterprise-owner-succession.md)
- [IndexedDB migration implementation record](indexeddb-migration-plan.md): shipped storage architecture, recovery boundaries and remaining cleanup.
- [Education progression replay design](annual-01-education-progression-replay-design.md)

### Economy, finance and employment
- [Whole economic system audit](whole-economic-system-audit-2026-12-30.md)
- [Cross-domain economy and money-flow audit](cross-domain-economy-money-flow-audit-2026-12-30.md)
- [Canonical money-flow and annual-ledger design](canonical-money-flow-and-annual-ledger-design-2026-12-30.md)
- [Settlement currency and economic values audit](economic-values-settlement-currency-audit-2026-12-29.md)
- [Job-role employment audit](job-role-employment-audit-2026-12-29.md)
- [Institution-linked role employment architecture](institution-linked-role-employment-architecture-2026-12-31.md)

### Education, data and other domain audits
- [Education annual-pipeline transaction audit](education-annual-pipeline-transaction-audit-2026-12-30.md)
- [Education graduation transaction audit](education-graduation-transaction-audit-2026-12-30.md)
- [Education multi-award degree pathways audit](education-multi-award-degree-pathways-audit-2026-12-30.md)
- [Legacy import integrity audit](data-01-legacy-import-integrity-audit-2026-12-30.md)
- [IndexedDB migration plan and implementation notes](indexeddb-migration-plan.md)
- [Disaster historical-correctness audit](disaster-historical-correctness-audit-2026-12-30.md)
- [Event-log retention policy](event-log-retention-policy.md)
- [Character Manager button audit](character-manager-button-audit-2026-12-30.md)

## User and workflow guides

- [Settlement Manager user guide](settlement-manager-guide.md)
- [World Patch Manager](world-patch-manager.md)
- [Story Organiser selective import](story-organiser-import.md)
- [Full name history](FULL_NAME_HISTORY.md)

## Subsystem documentation

The detailed references are grouped by owning subsystem under [modules/](modules/).

| Subsystem | Practical guide | Detailed reference |
|---|---|---|
| Apprenticeship | [README](modules/apprenticeship/README.md) | [Reference](modules/apprenticeship/apprenticeship-doc.txt) |
| Character and family | — | [Reference](modules/character/character-doc.txt) |
| Character economy | [Consolidated wealth](modules/character/economy-README.md) | — |
| Core, storage and transactions | — | [Reference](modules/core/core-docs.txt) |
| Crime and vendettas | — | [Reference](modules/crime/crime-docs.txt) |
| Culture | [README](modules/culture/README.md) | [Reference](modules/culture/culture-docs.txt) |
| Diagnostics | — | [Reference](modules/diagnostics/diagnostics-doc.txt) |
| Disasters | — | [Reference](modules/disaster/disaster-doc.txt) |
| Economy | [README](modules/economy/README.md) | — |
| Education | [README](modules/education/README.md) | [Reference](modules/education/education-doc.txt) |
| Events | [README](modules/events/README.md) | — |
| Government | [README](modules/government/README.md) | [Reference](modules/government/government-docs.txt) |
| Households and residences | [README](modules/households/README.md), [Residences](modules/households/residences-README.md) | [Reference](modules/households/household-doc.txt) |
| Industry | [README](modules/industry/README.md) | [Reference](modules/industry/industry-doc.txt) |
| Locations | [README](modules/location/README.md) | [Reference](modules/location/location-docs.txt) |
| Names | [README](modules/names/README.md) | [Legacy reference](modules/names/name-docs.txt) |
| Ranks | [README](modules/ranks/README.md) | [Reference](modules/ranks/rank-docs.txt) |
| Relationships | [README](modules/relationships/README.md) | [Reference](modules/relationships/relationship-docs.txt) |
| Religion | — | [Reference](modules/religion/religion-docs.txt) |
| Roles | [README](modules/roles/README.md) | [Reference](modules/roles/roles-docs.txt) |
| Selectors | — | [Reference](modules/selectors/selectors-docs.txt) |
| Settlements | [README](modules/settlement/README.md) | [Reference](modules/settlement/settlement-docs.txt) |
| Data Manager | [README](modules/tabs/data-manager-README.md) | — |
| Matchmaker | [README](modules/tabs/matchmaker-README.md) | [Reference](modules/tabs/matchmaker-docs.txt) |
| Family Tree | [README](modules/tree/README.md) | — |

## Operational references

- [Script load order](reference/load-order.txt): canonical `index.html` script order and standalone page sequences. Verify each page's own script tags before changing dependencies.
- [Repository structure inventory](reference/repository-structure.txt): generated tracked-path inventory, not an architecture or dependency map.
- [Quarantined accessor audit](archive/quarantine/accessor-audit.txt): preserved historical material only. It is not current implementation guidance.

## Regression testing

- [Regression workflow](../.github/workflows/regression-tests.yml)
- [Node regression suite](../tests/): run with `node --test tests/*.test.js`.
- [Browser regression suite](../tests/browser/): run with `npm run test:browser` after `npm ci` and `npx playwright install chromium`.

## Documentation maintenance rules

1. Keep all maintained documentation inside `docs/`; do not add subsystem READMEs or documentation text files back under `js/`.
2. Group subsystem documents under `docs/modules/<subsystem>/`. Keep project-wide guides and audits at the top level.
3. Put generated inventories and operational references under `docs/reference/`; keep quarantined material under `docs/archive/quarantine/`.
4. Update this index whenever documentation is added, renamed, moved or retired.
5. Update the relevant subsystem guide in the same change as a contract, default, calculation, dependency, persistence or visible-behaviour change.
6. Regenerate the repository structure inventory after tracked paths change. Update the load-order reference only when script tags or dependencies change.
7. Distinguish source inspection, automated tests and browser/runtime verification. Never imply one proves another.
8. Treat source code as authoritative when documentation conflicts with implementation, then correct the documentation.
