# Settlement Manager

This is the practical maintenance guide for the Settlement domain and its Manager UI. The deeper `docs/modules/settlement/settlement-docs.txt` remains the detailed dependency and load-order reference; use this README for day-to-day development and safe save-file editing.

## What Settlement owns

Settlement stores the civic and economic state attached to an inhabited Location. It does not own the geographical place, its parent/child hierarchy, the characters who live there, or the enterprises, residences, schools and religious institutions located there.

The owning domains remain authoritative:

- **Location** owns places, location types, hierarchy, current leaders and leadership history.
- **Character** owns character identity, residence/movement history, professions and skills.
- **Industry** owns enterprises, workers, enterprise finances and shareholders.
- **Residence** owns residences, units, occupancy and property ownership.
- **Education** owns schools, students, degrees and teachers.
- **Religion** owns religions and places of worship.
- **Crime** and **Disaster** own their respective records and histories.

Settlement queries combine those domains to calculate settlement-scoped views. Do not copy their records into `settlementData`.

## Files and responsibilities

| File/group | Responsibility |
|---|---|
| `settlement-*-definitions.js` | Authoritative catalogs and constants for ranks, features, government, justice, fiscal limits, laws, finance, prosperity and education. |
| `settlement-*-rules.js` | Pure validation and eligibility policy. Rules do not persist data. |
| `settlement-state.js` | Derived indexes and subscriptions over canonical settlement data. It is not the source of truth. |
| `settlement-command-commit.js` | Shared transaction boundary: write candidate, rebuild indexes, save once, publish once; restore the prior record if persistence fails. |
| `settlement-queries.js` | Read-only settlement records and settlement-scoped role/apprenticeship aggregates. |
| `settlement-*-queries.js` | Focused read-only calculations for rank, features, laws, education, religion, employment, economy, crime and prosperity. |
| `settlement-*-commands.js` | Validated mutations for features, government, fiscal policy, laws, wealth, debt, rank and specialization. |
| `settlement-factory.js` | Validates eligible Location records and creates the canonical default settlement record. |
| `settlement-annual-processor.js` | Processes annual settlement effects, including debt interest, with per-settlement failure isolation. |
| `settlement-view-models.js` | Builds presentation-ready settlement summaries and tab-specific views. |
| `settlement-ui-state.js` | Transient selected settlement, active tab and filter state. It does not persist canonical settlement facts. |
| `settlement-ui-list.js` | Reusable settlement list rendering. |
| `settlement-tabs.js` | Settlement tab registration helpers. |
| `modals-settlement-*.js` | Settlement editing and management dialogs. They call queries and commands rather than writing canonical data directly. |
| `settlement-manager-bootstrap.js` | Configures tabs, loads the selected settlement context, renders the sidebar, wires topbar actions and refresh subscriptions. |
| `settlement-*-tab.js` in `js/tabs/` | Individual Manager tab renderers. |
| `settlement-tab-helpers.js` | Shared escaping, formatting, empty-state, toast and refresh helpers for the tab renderers. |

The page shell and script load order live in `SettlementManager.html`. The detailed module inventory, dependency graph and load-order notes are in `docs/modules/settlement/settlement-docs.txt`.

## Canonical data

Settlement records are stored in the main save object at:

```js
masterData.data.settlementData
```

This is an object keyed by the **Location ID**, not by the settlement name and not by a separately generated settlement ID:

```js
masterData.data.settlementData[locationId]
```

The `locationId` field inside the record must match its object key. One location can have at most one settlement record.

### Default settlement record

The factory currently creates the following base shape. Values below are illustrative except where the source defines a fixed default:

```json
{
  "locationId": "place_example_town",
  "rankId": "hamlet",
  "specializationRoleId": null,
  "featureIds": [],
  "wealth": 0,
  "totalDebt": 0,
  "taxRate": 10,
  "tradeTariff": 5,
  "industryTaxRate": 8,
  "educationBudget": 0,
  "governmentSalaryBudget": 0,
  "infrastructureBudget": 0,
  "militaryBudget": 0,
  "educationSpending": 0,
  "infrastructureSpending": 0,
  "militarySpending": 0,
  "budgetAllocationYear": null,
  "governmentType": "none",
  "justiceSeverity": "medium",
  "useReligiousLawsAsCivil": false,
  "stateReligionId": null,
  "hasWatch": false,
  "watchSize": 0,
  "watchFounded": null,
  "foundedYear": 1,
  "lastUpgraded": 1,
  "baseProsperity": 50,
  "disasterImpacts": [],
  "crimeImpacts": [],
  "civilLaws": [],
  "demolitionHistory": []
}
```

Important notes:

- The factory chooses the lowest currently defined rank. The example `rankId` is illustrative; use an ID that exists in `SettlementRankDefinitions.RANKS`.
- `baseProsperity` must match `SettlementProsperityDefinitions.BASE_PROSPERITY`. It is a stored baseline input used to avoid a crime/prosperity query cycle; it is not the calculated prosperity score.
- `foundedYear`, `lastUpgraded`, history years and annual-processing years must be valid world years.
- `rankId`, `specializationRoleId`, `stateReligionId`, and every item in `featureIds` are references to records/catalog entries owned by their respective domains.
- The factory validates that the referenced Location exists, has priority 2–5, and has no non-deprecated descendant at a more local priority.
- Commands may add further managed fields and history arrays over time. Do not delete unknown fields simply because they are not in the base factory shape.

## How the Manager works

The Settlement Manager is location-context driven:

1. The sidebar lists locations that already have a settlement record and labels each one with the shared root-to-leaf Location hierarchy formatter, so identically named places remain distinguishable.
2. Selecting one sets `SettlementUIState.selectedLocationId`.
3. The active tab receives a context containing `locationId`, a defensive settlement-data projection and a view model.
4. Tabs render from view models and read-only query APIs.
5. Edit actions call the appropriate command. The command validates a candidate record and passes it to `SettlementCommandCommit`.
6. The commit boundary updates canonical storage, rebuilds indexes, persists and publishes the change. A failed save restores the previous canonical record.

The Manager has tabs for Overview, Economy, Features, Roles, Industry, Residence, Education, Religion, Crime and History.

The Manager does not currently provide a character-assignment form or a free-standing location picker. Character-based role and apprenticeship information is aggregated from Character, Role and Location queries for the selected settlement's geographic subtree. Leadership appointments are owned by Location. If a future Settlement workflow needs to choose a character, use the shared `openCharacterSelector(options)` / `CharacterSelector` component; do not build a private character dropdown. If a future workflow needs a location destination or parent, use the same cascading parent-to-child location picker pattern as Location, Government and Education managers. The generic `buildLocationDropdown()` is appropriate for broad flat filters, not for choosing a hierarchy-dependent parent or destination.

The native selects currently present in Settlement tabs are bounded policy or display filters (for example justice severity, religion, residence status/condition and history event kind). They are not character or location selectors and should remain tied to their authoritative option definitions/query results.

## Budget allocations versus actual spending

The Economy tab exposes two separate concepts:

- **Budget allocations:** four stored target amounts: `educationBudget`, `governmentSalaryBudget`, `infrastructureBudget` and `militaryBudget`. The user-facing editor is `openBudgetAllocationModal()` in `modals-settlement-economy.js`; it reads through `SettlementQueries.getBudgetAllocation()` and writes through `SettlementFiscalCommands.setBudgetAllocation()`.
- **Actual spending:** `educationSpending`, `infrastructureSpending` and `militarySpending`. These are read by SettlementEconomyQueries for expense and crime calculations. The Spending modal is read-only.

Allocation updates are partial. Omitted/blank fields are unchanged; supplied values must be finite and non-negative. There is no percentage split, maximum, or treasury-balance cap in the current rules. A changed allocation save stamps `budgetAllocationYear` with the current world year; a no-op does not change the stamp.

**Do not claim these targets are automatically spent.** The current `settlement-annual-processor.js` applies debt interest only. It does not copy allocation targets into actual spending or distribute money to Education. That annual disbursement workflow remains separate future work. The save/reload UI path is covered by `tests/browser/settlement-manager.test.js` and passed in workflow [52601128515](https://github.com/LadyBuu/Currents-V05/actions/runs/52601128515). The overall browser suite still has separate Data Manager smoke failures.

### Mobile navigation

The sidebar is a responsive off-canvas panel on narrow screens. The burger button opens/closes it, the backdrop closes it, Escape closes it, and selecting a settlement closes it. The button exposes its state through `aria-expanded`; the sidebar and backdrop expose their hidden state to assistive technology.

## Public APIs and safe mutation

Common read APIs:

```js
SettlementQueries.getSettlementData(locationId)
SettlementQueries.getAllSettlements()
SettlementQueries.hasSettlement(locationId)
SettlementQueries.getSettlementCount()
SettlementState.rebuildIndexes()
SettlementState.subscribe(callback)
SettlementViewModels.buildSettlementSummary(locationId)
```

`SettlementQueries.getSettlementData()` and `getAllSettlements()` return defensive copies. Editing a returned object does not update the save.

Creation APIs:

```js
SettlementFactory.getDefaultSettlement(locationId, overrides)
SettlementFactory.createSettlement(locationId, overrides)
SettlementFactory.ensureSettlement(locationId, overrides)
SettlementFactory.ensureAllSettlements(overrides)
```

Use the specific command APIs for edits. Examples include:

```js
SettlementFeatureCommands.buildFeature(locationId, featureId)
SettlementFiscalCommands.updateFiscalPolicy(locationId, update)
SettlementGovernmentCommands.setGovernmentType(locationId, governmentType)
SettlementGovernmentCommands.setStateReligion(locationId, religionId)
SettlementWealthCommands.adjustWealth(locationId, delta, options)
SettlementDebtCommands.borrow(locationId, amount)
SettlementDebtCommands.repayDebt(locationId, amount)
SettlementRankCommands.upgradeSettlementRank(locationId)
SettlementSpecializationCommands.setSpecialization(locationId, roleId)
SettlementLawCommands.addCivilLaw(locationId, lawData)
```

Check the current command file for the exact argument shape and return contract before calling a method; command names and accepted options are the code-level authority. A successful command returns a success result. A failed validation or persistence operation returns a failure result or throws according to that method's documented contract.

**Do not write directly to `masterData.data.settlementData` from UI code.** Do not mutate query results. Do not edit State indexes. Commands are the only normal mutation path.

## Settlement Manager styling

`SettlementManager.html` loads theme and shared base styles, then `css/settlement-manager.css` as its sole page stylesheet. The page has no inline style blocks and does not load the shared manager-shell override stylesheet or script. Settlement tabs and modals render classes only; keep new layout and component rules in the page stylesheet and use theme variables. For dynamic bar values, use native `progress` elements rather than inline width attributes.

## Editing save JSON manually

Manual edits are possible, but they bypass command validation, cross-domain cleanup, index rebuilds and transaction rollback. Use the UI/commands whenever possible.

1. Export or copy the actual save file and make a backup before editing.
2. Close the app or ensure it cannot save over the file while you edit.
3. Find `data.settlementData` in the save JSON.
4. Find the settlement by its Location ID key.
5. Edit only the intended field. Keep the key and the record's `locationId` identical.
6. Preserve valid JSON syntax: double-quoted property names and strings, commas between fields, no trailing commas, and numbers/booleans/null as JSON values rather than quoted strings.
7. Save as UTF-8 JSON, import it through the app and check the affected settlement tabs.
8. Run the validation checklist below and inspect the browser console for integrity warnings.

Example of a minimal valid entry:

```json
{
  "data": {
    "settlementData": {
      "place_example_town": {
        "locationId": "place_example_town",
        "rankId": "hamlet",
        "specializationRoleId": null,
        "featureIds": [],
        "wealth": 1200,
        "totalDebt": 100,
        "taxRate": 10,
        "tradeTariff": 5,
        "industryTaxRate": 8,
        "educationBudget": 0,
        "governmentSalaryBudget": 0,
        "infrastructureBudget": 0,
        "militaryBudget": 0,
        "educationSpending": 0,
        "infrastructureSpending": 0,
        "militarySpending": 0,
        "budgetAllocationYear": null,
        "governmentType": "none",
        "justiceSeverity": "medium",
        "useReligiousLawsAsCivil": false,
        "stateReligionId": null,
        "hasWatch": false,
        "watchSize": 0,
        "watchFounded": null,
        "foundedYear": 1,
        "lastUpgraded": 1,
        "baseProsperity": 50,
        "disasterImpacts": [],
        "crimeImpacts": [],
        "civilLaws": [],
        "demolitionHistory": []
      }
    }
  }
}
```

This is a structural example, not a recommended way to create a settlement. In a real save, preserve the surrounding `data` object and use IDs and years valid in that save. Do not replace the entire save with this abbreviated fragment.

### When does a place appear in Settlement Manager?

A place is **eligible** for a settlement record only when all of the following are true:

1. The place exists in the canonical Location data and can be retrieved by `LocationQueries.getPlace(locationId)`.
2. Its Location type resolves through `LocationQueries.getLocationTypePriority(place.typeId)` to priority **2, 3, 4 or 5**.
   - Priority 2 represents regions / districts.
   - Priority 3 represents counties / duchies.
   - Priority 4 represents towns / villages.
   - Priority 5 represents localities / compounds.
   - Priority 1 (country) remains ineligible because it is the world-level administrative container, not a settlement site.
3. It is the **most specific available place in its branch**. If any non-deprecated descendant has a higher Location priority (a more local level), the ancestor is rejected. For example, a region containing a county cannot itself receive a settlement while that county exists; if the county contains no town or locality, the county can receive it.
4. No settlement record already exists for that Location ID.
5. The factory can build a valid default record. The current world year, lowest settlement rank and base prosperity definition must be available. Any supplied overrides must also be valid (for example, an existing rank or role ID and a valid founded year).

Eligibility and creation are separate concerns, but creation is automatic. **Settlement Manager calls `SettlementFactory.ensureAllSettlements()` at startup and after Location data changes.** It scans the shared Location hierarchy and creates records for every active, eligible, most-specific place. Existing records are preserved. A place with a more-local eligible descendant is skipped, so a parent and its child do not both receive automatically generated records in the same branch.

The Settlement Manager sidebar now renders the shared `LocationUIList` tree rather than maintaining a second settlement-only list. Selecting a location opens its settlement context when a record exists; an ineligible location explains that a more-specific eligible location must be selected. No manual Create dialog or separate location picker is required.

### Validation checklist

- [ ] `data.settlementData` is a JSON object, not an array or string.
- [ ] Every key is an existing Location ID.
- [ ] Every record is an object and `record.locationId` exactly matches its key.
- [ ] The referenced place still exists and has an eligible Location type (priority 2, 3, 4 or 5).
- [ ] No non-deprecated descendant has a higher, more local Location priority.
- [ ] There is no second settlement record for the same location.
- [ ] `rankId` exists in `SettlementRankDefinitions.RANKS`.
- [ ] `specializationRoleId` is null or references an existing role.
- [ ] `stateReligionId` is null or references an existing religion.
- [ ] Every `featureIds` item exists in the feature catalog.
- [ ] Numeric values are finite JSON numbers, not strings, `NaN` or `Infinity`.
- [ ] `wealth`, `totalDebt`, budgets, spending and rates are sensible for their fields; fiscal rates remain within the bounds in `SettlementFiscalDefinitions`.
- [ ] `governmentType` and `justiceSeverity` match the current Government definitions.
- [ ] Boolean fields are actual `true`/`false`; empty optional references use `null`.
- [ ] All year fields are valid world years.
- [ ] Arrays such as `featureIds`, `disasterImpacts`, `crimeImpacts`, `civilLaws`, `demolitionHistory` and any command-managed histories remain arrays.
- [ ] `baseProsperity` matches the current `SettlementProsperityDefinitions.BASE_PROSPERITY`.

A JSON parser only checks syntax. It does not prove that referenced locations, roles, religions, ranks or features exist. After import, use the UI and the relevant domain integrity checks; a settlement that parses can still be semantically invalid.

## Tests

From the repository root:

```bash
npm test
npm run test:browser
```

The settlement-specific Node regressions currently include settlement law/crime integration and education-budget transaction behaviour. The browser regression for this maintenance change verifies the mobile burger menu, backdrop/Escape dismissal and that the shared selector dependencies load on the Settlement Manager page.


## Shared manager chrome

`SettlementManager.html` loads `css/settlement-manager.css` for settlement-specific components, followed by `css/manager-shell.css`. The shared stylesheet owns the top bar, action grouping, year and theme controls, tab strip, tab buttons, icon sizing, and mobile behaviour used across managers. Do not duplicate those selectors in the Settlement stylesheet. Keep tab markup on the shared `manager-subtabs` / `manager-subtab` contract; legacy `panel-tabs` and `tab-strip` variants are normalised by `js/core/manager-shell.js`.

## User-facing operation and calculation guide

The practical guide for using the Settlement Manager is now maintained at [docs/settlement-manager-guide.md](../../settlement-manager-guide.md). It documents each tab, where to change common settings, which settings remain API-managed, and the current formulas for income, expenses, efficiency, debt ratio, crime rate, prosperity, religious unity, and rank upgrades.

Keep the two documents aligned:
- This README is the developer/maintenance entry point and canonical data safety guide.
- The user guide explains how to operate the current Manager and interpret its numbers.
- `docs/modules/settlement/settlement-docs.txt` remains the detailed architecture, dependency, and load-order contract.

When changing a formula, threshold, default, setting workflow, or UI capability, update the user guide in the same change. In particular, preserve the distinction between calculated financial estimates and actual annual treasury transactions: annual processing currently applies debt interest only.
