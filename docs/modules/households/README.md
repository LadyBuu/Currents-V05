# Household Module

**Location:** `js/households/`

This guide describes the Household domain as implemented in the current source. It covers household records, membership, family/household structure, household staff, household-owned enterprises, household finances, succession, and the residence subsystem that shares this directory.

The executable modules are the source of truth. The older `household-doc.txt` is retained as a historical/deep reference; it is not a substitute for checking current command validation and exported APIs.

## What the module owns

Household Manager owns:
- Household identity, name, founding year, location association, status, reputation, wealth, debt, and notes.
- Household members and the current household head.
- Household departments.
- Household staff positions and assignments.
- Household event, name, vacancy, activity, and crime-related history.
- Household resources and household economic processing.
- Household succession, inheritance workflows, merges, splits, and cadet branches.
- Household-side indexes linking households to enterprises and optional principal residences. Physical occupancy is separately owned by ResidenceSystem.

It does **not** own:
- Character identity, birth/death facts, age, or canonical character fields. Those belong to Character.
- The place catalogue or parent/child location hierarchy. Those belong to Location.
- Enterprise records, enterprise workers, shareholder holdings, or enterprise financial calculations. Those belong to Industry.
- Residence records, units, ownership, rental agreements, or residence staff. Those are owned by `ResidenceSystem`, documented separately in [residences-README.md](./residences-README.md).
- Global persistence/storage implementation. The module uses the application's existing `masterData` and dirty-save boundary.

## Files and responsibilities

| File | Responsibility |
|---|---|
| `household-constants.js` | Frozen catalogues, economic tiers, event definitions, service definitions, residence catalogues, and thresholds. |
| `household-rules.js` | Pure policy and calculations: succession eligibility, status, demographics, debt interest, bankruptcy checks, unit statistics, and repair calculations. |
| `household-view-models.js` | Display labels, status options, badge text, colour decisions, and presentation helpers. |
| `household-orchestration.js` | Shared orchestration/commit helpers used by household workflows. |
| `household-state.js` | Canonical hydration, normalized in-memory collections, indexes, subscriptions, UI state, and integrity diagnostics. |
| `household-queries.js` | Read-only household/member/staff/enterprise/succession queries and detached snapshots. |
| `household-commands.js` | Validated household/member/department/staff mutations, membership mirroring, persistence, and event publication. |
| `household-economy.js` | Wealth, debt, resources, income/expense calculations, trade, annual economy, food consumption, and bankruptcy. |
| `household-assignment.js` | Higher-level workflows: newborn placement, spouse placement, succession, inheritance, household transfer, merge, split, and cadet branch. |
| `household-servant.js` | Household service/staff quality and related servant-system calculations and workflows. |
| `household-bootstrap.js` | Dependency checks, hydration, integrity checks, and public `window.Household` namespace setup. |
| `household-ui-list.js` | Household list, overview, filters, and UI rendering. |
| `modals-household.js` | Household creation, editing, membership, head, departments, name history, and household detail workflows. |
| `modals-household-economy.js` | Household wealth, debt, resources, trade, economic events, and financial history UI. |
| `modals-household-staff.js` | Household staff position and assignment UI. |
| `modals-assign-staff.js` | Staff assignment helper modal. |
| `modals-household-snapshot.js` | Household snapshot/history presentation. |
| `modals-helper.js` | Shared modal helpers used by household workflows. |
| `residence-system.js` | Canonical residence records, units, occupancy, ownership, rental, payments, staff, histories, queries, and diagnostics. |
| `modals-residence*.js` | Residence creation/editing, details, owner/renter management, vacancy, history, and staff UI. |
| `modals-residence-occupancy.js` | Dated character/household occupancy and multi-party rental agreement UI. |
| `modals-residence-history.js`, `modals-residence-vacancy.js` | Compatibility shims for residence history/vacancy modal entry points. |
| `household-doc.txt` | Legacy reference material; verify every statement against current source. |

## Storage and canonical records

Household data is stored in the project's shared `masterData.data` object:

| Collection | Owner | Purpose |
|---|---|---|
| `masterData.data.households` | Household | Canonical household records. |
| `masterData.data.householdPositions` | Household | Reusable household staff positions. |
| `masterData.data.householdAssignments` | Household | Character assignments to household positions. |
| `masterData.data.residences` | ResidenceSystem | Canonical residence records and their units/history. |

The Household state module hydrates detached copies, normalizes missing array/object containers, checks record IDs for duplicates, and builds lookup/reverse indexes. It does not silently invent missing domain facts such as a household's wealth, reputation, founding year, or status. Missing facts should be treated as incomplete data that needs deliberate migration or repair.

The current state module normalizes these household array fields when absent:
`members`, `departments`, `enterprises`, `enterpriseHistory`, `eventLog`, `nameHistory`, `residenceHistory`, `vacancyHistory`, `damageHistory`, `activityLog`, `crimeHistory`, `vendettas`, and `alliances`.
It also ensures `economy` and `resources` are objects. This shape normalization is not a licence to omit required fields when creating a new record; use `HouseholdCommands.createHousehold()`.

## Household record concepts

A household record contains an ID and name, location reference, founding year, status, reputation, wealth, debt, power score, notes, members, departments, and historical/economic collections.

The creation command supplies the initial structure, including:
- Empty member and department lists.
- Initial name history and event log.
- Enterprise and residence-related history containers.
- An economy object with its processing watermark.
- Resource balances for food, livestock, and goods.
- Activity, vacancy, damage, and crime-related histories.

The command resolves `locationId` against canonical `LocationState`. The saved `locationName` is derived from the resolved place, not trusted from a caller. An empty location is allowed; a non-empty invalid ID is rejected.

A household's current status is a domain fact, but the query layer also computes status facts from its members and lifecycle state. Use `HouseholdQueries.getHouseholdStatus()` or the composite details query when displaying status. Do not assume a stored status string alone tells the whole story.

## Members, heads, and character history

A household member is a character reference with a household role/type and membership metadata. A member can be a family member or staff member. A household has at most one current head flag; changing the head clears the previous head assignment.

Membership is cross-domain:
- `households[].members` is the household-side membership record.
- Character history is maintained through the Character command layer, including the character's household history.
- Household queries expose the relationship; the Character domain remains the authority for the character record.

Use `HouseholdCommands.addMember()`, `removeMember()`, `updateMember()`, `transferMember()`, and `setHead()`. A transfer closes the previous household membership and opens the new one while carrying forward the role/type unless explicitly overridden. The command checks for duplicate current membership and rejects a character appearing in multiple households until that inconsistency is repaired.

Do not directly edit `members` or a character's household history in isolation. That creates two versions of the same relationship and can break selectors, household counts, and temporal snapshots.

Deceased characters are still part of historical records. The household domain has death handling and historical cleanup; death should not be treated as a reason to erase a person's previous household membership.

## Heads, succession, inheritance, and family structure

The current head is represented on the member entry. Use:
- `HouseholdCommands.setHead()` to explicitly appoint or clear a head.
- `HouseholdCommands.autoAssignHead()` for the domain's local successor selection.
- `HouseholdAssignment.getHouseholdHeirs()` / `HouseholdQueries.getHouseholdHeirs()` to inspect eligible heirs.
- `HouseholdAssignment.processHouseholdInheritanceOnDeath()` to process households headed by a deceased character.
- `HouseholdAssignment.transferHouseholdToHeir()` to appoint an heir and optionally transfer associated enterprises.
- `HouseholdAssignment.autoAssignHouseholdHead()` for a single-household succession workflow.

Eligibility is policy-driven. The rules layer selects candidates using the available household/member/character facts and options such as reference year and age limits. Defaults are policy defaults, not historical truth. Pass explicit options when a scenario requires different eligibility rules.

When no eligible heir is found, the inheritance workflow can mark a household vacant. This is a lifecycle outcome, not deletion.

Other structural workflows:
- `createCadetBranch()` creates a new household from a parent household and selected members.
- `mergeHouseholds()` moves members from one household into a chosen surviving household and can transfer enterprises.
- `splitHousehold()` creates a new household and transfers selected members, with optional enterprise transfer.
- `transferCharacterToHousehold()` moves an individual into a target household.
- `assignNewbornToHousehold()` resolves a newborn's household from an explicit target, mother's household, father's household, or a location-based fallback, in that order.
- `assignToSpouseHousehold()` handles spouse placement through the assignment domain.

These are multi-step operations. Inspect their returned result for partial completion and failed sub-transfers; do not assume every workflow is an all-or-nothing transaction unless its implementation explicitly guarantees rollback.

## Departments and staff

Departments are household-owned groupings. Staff positions and assignments are separate collections:
- `householdPositions` defines a position (name, optional department, required role/skill, description, priority).
- `householdAssignments` connects a character to a position and household, with assignment timing/status metadata.

Use `HouseholdCommands.createPosition()`, `updatePosition()`, `deletePosition()`, `assignCharacterToPosition()`, `endAssignment()`, and `deleteAssignment()`. Queries include assignments by position, character, or household and active-only filtering.

A character can have historical assignments. Ending an assignment is different from deleting it: ending preserves the record with its end metadata; deletion is a permanent correction/removal. Do not delete historical assignments just because a character leaves a household or dies unless the requested operation is an actual record correction.

Household staff and residence staff are different systems. Household staff positions belong to the household; residence staff positions belong to a residence and may be tied to a unit. Do not interchange their IDs or command APIs.

## Enterprises and cross-domain ownership

Household records keep an enterprise association/index for household-owned enterprises. Industry owns the enterprise itself, including its type, leader, workers, financials, shareholders, and history.

Use Industry commands to change enterprise ownership. Household commands such as `setHouseholdEnterprises()`, `addEnterpriseToHousehold()`, and `removeEnterpriseFromHousehold()` maintain the household-side index; they are not a replacement for the Industry ownership command.

Household inheritance, merge, and selected split workflows can coordinate enterprise transfers. They require the Industry command subsystem to be available when a transfer is requested. Check the returned transfer result and any partial-failure details.

## Household economy

The economy module owns calculations and mutations for household finances and resources.

Financial fields:
- `wealth`: current household money/balance.
- `debt`: current debt.
- `resources`: resource balances such as food, livestock, and goods.
- `economy`: processing watermark and transaction history.

Household operating income includes configured household income sources, school profits, enterprise net results and residence rental income. Member employment income is calculated separately from dated employment records and is not added to household cash by default. Legacy profession salary fields remain stored for compatibility but are no longer treated as permanent annual income. Expenses can include configured expense categories, wages, tuition, maintenance/food costs, debt-related costs, and rent paid by the household. The actual annual calculation is defined by `HouseholdEconomy.calculateAnnualIncome()` and `calculateAnnualExpenses()`; inspect these functions before adding a new income/expense source.

Important APIs:
- `getHouseholdWealth()`, `getHouseholdDisposableCash()`, `getHouseholdDebt()`, `getHouseholdResources()`.
- `getHouseholdNetWorth()` and `getHouseholdFinancialSummary()` for consolidated reporting. These delegate to `WealthSystem`; they do not move personal funds into the household.
- `getHouseholdEconomicTier()` classifies the consolidated net-worth figure.
- `getFinancialTransfers()` reads the household side of the transfer ledger.
- `updateHouseholdWealth()`, `modifyHouseholdDebt()`, `updateHouseholdResources()`.
- `calculateRentIncome()`, `calculateRentExpenses()`.
- `receiveSalary()`, `trackTuitionExpense()`, `receiveSchoolProfit()`.
- `executeTrade()` for transfers between two households. Supported trade values are wealth, food, livestock, and goods.
- `triggerEconomicEvent()` / `applyRandomEconomicEvent()`.
- `processAnnualEconomy()`, `catchUpHouseholdEconomies()`, and `consumeAnnualFood()`.
- `isBankrupt()` and `handleBankruptcy()`.

Annual processing calculates income and expenses for the requested year, updates wealth, records an economy transaction, and marks the year as processed to prevent duplicate catch-up charges. Check the `processedThrough` watermark before manually repairing annual economy data.

Bankruptcy handling is explicit. When processed, it sets wealth and debt to zero and changes household status to `bankrupt`, recording the status change. Do not use it as a generic way to close or dissolve a household.

Economic tiers and event definitions live in `HouseholdConstants`; policy calculations live in `HouseholdRules`. The constants are deeply frozen. Do not mutate them at runtime or create duplicate catalogues in UI files.

## Location hierarchy

Household location is a single reference to a canonical place ID, not a copied location tree. Commands validate a non-empty `locationId` through `LocationState.getPlaceById()` and derive the display name.

UI location pickers should follow the application's shared parent-to-child location hierarchy. Do not store a display path in `locationId`, and do not invent a separate household-only location catalogue. When changing a household's location, use `HouseholdCommands.updateHousehold()` and verify the selected place ID exists.

## Module API map

| Need | API |
|---|---|
| Read one/all/filter households | `HouseholdQueries` |
| Read member/head/demographics | `HouseholdQueries.getHouseholdMembers()`, `getHouseholdHead()`, `getDemographics()` |
| Read temporal household state | `HouseholdQueries.getHouseholdSnapshot()`, `getCharacterHouseholdSnapshot()` |
| Create/update/delete household | `HouseholdCommands` |
| Add/remove/transfer members | `HouseholdCommands` |
| Change household head | `HouseholdCommands.setHead()`, `autoAssignHead()` |
| Manage departments | `HouseholdCommands` |
| Manage staff positions/assignments | `HouseholdCommands` |
| Household inheritance/merge/split | `HouseholdAssignment` |
| Household finance and annual processing | `HouseholdEconomy` |
| Household service/staff quality | `HouseholdServant` |
| Residence and unit operations | `ResidenceSystem` |
| UI bootstrap/integrity | `HouseholdBootstrap`, `HouseholdState` |

Commands return structured results, typically `{ success: true, data }` or `{ success: false, code, reason }`. Always check `success` before updating UI state or starting a dependent operation.

## Safe manual JSON editing

Manual editing should be a recovery/maintenance tool, not the normal mutation path.

1. Export a full backup before editing.
2. Work on a duplicate project file.
3. Identify the correct canonical collection: households, household positions, household assignments, or residences.
4. Read the matching state normalizer, command allowlist, and domain-owned-field rules.
5. Keep IDs unique and all references valid.
6. Parse the complete edited document with a strict JSON parser.
7. Reload the project and inspect household/residence integrity diagnostics and the browser console.

JSON rules:
- Use double quotes for property names and string values.
- No trailing commas, comments, or JavaScript expressions.
- Use `null` for an absent reference; do not use `"null"` or `"undefined"`.
- Use numbers for years, money, and counts, not quoted strings.
- Do not duplicate IDs.
- Do not paste a partial object into the middle of the document without checking commas/brackets around it.

Example household record shape (illustrative, not a complete import template):

```json
{
  "id": "house-example",
  "name": "Example Household",
  "locationId": "place-example",
  "locationName": "Example Place",
  "foundedYear": 1200,
  "status": "active",
  "reputation": 10,
  "wealth": 0,
  "debt": 0,
  "powerScore": 0,
  "members": [],
  "departments": [],
  "notes": ""
}
```

This example omits system-managed histories and economy/resource containers. Use `HouseholdCommands.createHousehold()` to create a complete record. Do not paste this minimal example as a live record.

Do not manually edit these mirrored or system-managed fields in isolation:
- `members` and character `householdHistory`.
- Legacy household `residenceId` / `residenceUnitNumber` and unit `householdId` compatibility references. They are not a complete record of physical whereabouts; use dated ResidenceSystem occupancy records.
- Household `enterprises` and Industry enterprise ownership.
- `economy.processedThrough` and annual transaction history.
- `nameHistory`, succession/head history, or event history.

For a genuine data repair, update both sides through the owning domain's command or a reviewed migration, then run integrity diagnostics.

## Diagnostics and troubleshooting

Use `HouseholdState` integrity reporting and `ResidenceSystem._diagnostics` for residence/occupancy checks. For current occupancy and rental semantics, see [Residence Subsystem](./residences-README.md). The bootstrap also checks required dependencies and cross-domain integration.

**A character appears in multiple households**
- Inspect all household member lists and the character's household history.
- Use the membership repair workflow; do not simply delete one array entry without reconciling character history.

**A household cannot be assigned a location**
- Confirm the location ID exists in `LocationState`.
- Confirm the picker saved the deepest intended place ID, not a display label or parent path.

**A household is missing or duplicated**
- Check `masterData.data.households` and duplicate IDs.
- Inspect hydration/bootstrap errors and filters.
- Do not create a second record with a new ID just to hide a broken reference.

**A household's enterprises are missing**
- Check the enterprise's canonical owner in Industry.
- Check the household's enterprise reverse index.
- Use the Industry ownership workflow and then verify the Household index.

**A household/residence assignment is inconsistent**
- Check the residence unit's occupancy and the household's residence reverse reference.
- Run the residence integrity report before attempting a second assignment.

**An annual balance looks wrong**
- Check income/expense calculation inputs and the processed-through year.
- Check whether a rent payment, salary, tuition item, school profit, or enterprise result was already recorded.
- Do not rerun an annual operation blindly; duplicate annual entries can compound financial changes.

## Developer checklist

When changing Household:
- [ ] Keep household writes in `HouseholdCommands`.
- [ ] Keep household reads in `HouseholdQueries`.
- [ ] Keep pure policy in `HouseholdRules`.
- [ ] Keep financial calculations/mutations in `HouseholdEconomy`.
- [ ] Keep succession and structural workflows in `HouseholdAssignment`.
- [ ] Keep residence records and unit occupancy in `ResidenceSystem`.
- [ ] Use Character commands for character-owned fields and history.
- [ ] Use Industry commands for enterprise ownership and enterprise data.
- [ ] Preserve historical records unless permanent deletion is explicitly intended.
- [ ] Check structured command results and partial-failure details.
- [ ] Update tests and this README when public behaviour or data shape changes.

## Source of truth

Start with:
- `household-constants.js`
- `household-rules.js`
- `household-state.js`
- `household-commands.js`
- `household-queries.js`
- `household-economy.js`
- `household-assignment.js`
- `household-bootstrap.js`

For UI behaviour, inspect `household-ui-list.js` and the relevant `modals-*.js`. For residence behaviour, use [residences-README.md](./residences-README.md) and `residence-system.js`.

This document explains current architecture and safe operating practices. It does not override command validation.


## Consolidated assets and net worth

The canonical non-residence asset registry is `masterData.data.householdAssets`, managed by `window.WealthSystem` in `js/economy/wealth-system.js`. Despite the collection name, records may be legally owned by a character, household, enterprise, or named external legal entity.

Household-owned assets are distinct from household cash:
- `households[].wealth` remains liquid household money.
- `households[].debt` remains household liabilities.
- `householdAssets` stores separately identified investments, financial instruments, land, non-residence property and valuable possessions.
- A record carries acquisition, valuation, ownership and disposal histories.

Use `WealthSystem.createAsset()`, `updateAsset()`, `transferAsset()`, and `disposeAsset()`. Disposals retain the record and history. Transfers preserve previous ownership. Do not edit the current owner without appending the matching history.

The Holdings tab now supports creating and valuing household-owned assets and displays a consolidated net-worth breakdown. The net-worth figure is derived, not stored. It includes household cash/debt, the personal liquid wealth and assets of recorded household members, property owned by the household or its members, and enterprise equity interests. Legal ownership is unchanged by consolidation.

A household's personal/member assets remain owned by the person or entity named on each record. Consolidation is a reporting view, not an automatic transfer into the household. Family-wide aggregation is available through `WealthSystem.getFamilyNetWorth(householdIds)`; it requires an explicit list of household IDs and does not infer a family from surnames or relationship edges.

See [Character Economy and Consolidated Wealth](../character/economy-README.md) for the complete asset schema, valuation semantics, currency limitations, double-counting rules, APIs and manual JSON validation.

## Independent residence occupancy and rental agreements

Physical residence is tracked separately from household membership. A character can remain a member of one household while living in a residence with people from other households. Do not change household membership merely because someone moves house.

The residence system stores two top-level collections in `masterData.data`:

- `residenceOccupancies`: dated physical-presence records. Each record has a stable `id`, `residenceId`, optional `unitId` / `spaceId`, `occupantType` (`character` or `household`), `occupantId`, `startYear`, optional `endYear`, optional `rentalAgreementId`, and notes.
- `residenceRentalAgreements`: dated rental contracts with `residenceId`, optional `unitId` / `spaceId`, `tenantParties[]`, optional `landlordType` / `landlordId`, `rentAmount`, `startYear`, optional `endYear`, status, and payment history. Each tenant party has `type`, `id`, and a normalized rent share.

A landlord is optional. If omitted, tenant rent remains an expense but no landlord income is created. If supplied, rent income is credited to the landlord's financial household. Character tenants and landlords are resolved to their current financial household when annual totals are calculated. Tenant shares default to equal shares when none are specified; explicitly supplied shares are normalized to 100%.

Use `ResidenceSystem.addOccupancy(input)`, `endOccupancy(id, year, reason)`, `getOccupantsAtResidence(residenceId, year)`, `createRentalAgreement(input)`, `endRentalAgreement(id, year, reason)`, and `getAnnualRentTotals(householdId, year)`. These commands mutate in-memory master data and mark it dirty; call `ResidenceSystem.persist()` once after a batch.

### Legacy migration and compatibility

The first occupancy/rental API access runs an idempotent migration of occupied legacy units into `residenceOccupancies`. Legacy unit records remain intact for backwards compatibility and are not treated as household-membership changes. Existing residence-level renter fields remain supported for old saves; a new rental agreement for a residence supersedes that legacy rental in annual rent totals. Ownerless legacy rentals are now permitted too.

Do not delete legacy `unit.householdId` or household `residenceId` fields during manual editing. They remain compatibility/reverse-index fields for existing screens and older commands. New code should use occupancy records as the authoritative history of who physically lived where. The household's `residenceId` is a principal-residence reference, not a complete whereabouts record.

For manual JSON edits, preserve unique IDs, valid residence/unit references, chronological year ranges, tenant share totals, and valid tenant/landlord references. Keep backups and run the normal save validation before reopening the application.


### Managing occupancy and rental agreements in the UI

The Residence Details modal now exposes **Occupancy & Rentals**. The same manager is loaded in Household Manager and Settlement Manager through `js/households/modals-residence-occupancy.js`.

- **Add occupant** opens the shared Character Selector or Household Selector. The occupant can be attached to a whole residence or a specific unit/space, with a start year and notes. This does not alter household membership or the household's principal-residence field.
- **End** closes an active occupancy record and preserves its history.
- **Create rental agreement** supports multiple character and/or household tenants, a rent amount, individual percentage shares, optional unit/space, start/end years, notes, and an optional landlord. Shares must total 100%.
- **End** closes the agreement without deleting it. Historical agreements remain visible in the manager.
- A landlord can be left blank. Rent is still included as tenant household expense; no landlord income is generated.

The Household Overview also shows current physical residences occupied by the household or its member characters. This list is calculated from active occupancy records and is intentionally separate from the household's optional principal residence. Use its Manage action to edit the underlying occupancy and rental records.


## Household closure wealth and former membership

When the final living member of a household dies, `HouseholdCommands.handleCharacterDeath()` records a terminal financial snapshot before setting the household's current `wealth` to zero. The snapshot is stored at `household.economy.terminalWealthSnapshot` and contains `year`, `wealth`, `debt`, a copy of `resources`, `reason`, and `recordedAt`. This is a historical closure balance, not the household's current spendable wealth. `HouseholdQueries.getHousehold()` exposes it as `terminalWealthSnapshot`, and `getHouseholdSnapshot(householdId, year)` exposes both `wealthAtClosure` and the closure-year wealth value.

Former members are derived from each character's `householdHistory`. A completed entry has a non-null `leftYear` and may include `leftReason`. `HouseholdQueries.getFormerHouseholdMembers(householdId)` returns the latest completed membership for each person who is no longer in the household's current `members` array. A person who later rejoins is treated as current, not former. Silent correction removals that intentionally use `recordHistory: false` do not create a historical departure.


## Consolidated wealth, transfers and employment

Household finances now have separate operational and reporting values:

- `households[].wealth` is household-owned cash. It remains the balance used by household expenses, annual processing, trades and bankruptcy.
- `getHouseholdDisposableCash(householdId)` currently returns that same household cash balance. Member cash and personal bank accounts are not available for shared spending.
- `getHouseholdNetWorth(householdId, {year, currency})` delegates to `WealthSystem.getHouseholdNetWorth()` and returns a structured result with `summary.netWorth`. It includes household cash/debt and the personal liquid wealth, assets, property and enterprise equity of eligible current household members.
- `getHouseholdFinancialSummary()` returns an ownership-aware breakdown. Household cash, member cash, member bank balances, household/member assets, property, enterprise equity and liabilities remain separately identifiable.
- `getHouseholdEconomicTier()` classifies consolidated net worth. This is a reporting tier, not a permission to spend member-owned funds.

The wealth calculation resolves members for its requested reference year, excludes staff, and excludes members who had not yet joined or had already died by that year. Former household members are not included in a current household calculation. Currency values are not silently converted; excluded currencies are returned in `excludedOtherCurrencies`.

### Transfers

`masterData.data.recurringPayments` stores payment instructions. `masterData.data.financialTransfers` is the canonical ledger of paid and failed occurrences. Use `RecurringPayments` for:

- `transfer(input)` for a one-off character/household transfer.
- `createRecurringPayment(input)`, `updateRecurringPayment(id, updates)`, `pauseRecurringPayment(id)`, `resumeRecurringPayment(id)`, and `completeRecurringPayment(id)` for schedules.
- `processDuePayments(asOfDate)` to process due weekly, monthly and annual occurrences through an explicit ISO date (`YYYY-MM-DD`). The current simulation clock is year-based. HouseholdEconomy processes schedules through `YYYY-12-31` at annual checkpoints; a controller with a more precise date should call the processor with that exact ISO date.
- `getTransfersForParty('household', householdId, filters)` to read the household's transfer history.
- `reverseTransfer(id, reason)` to create a linked counter-transfer. A paid transfer can be reversed only once.

Every paid occurrence debits the payer and credits the recipient in one synchronous `CrossDomainTransaction` with one persistence boundary. An occurrence key (`scheduleId|dueDate`) prevents duplicate payments. Insufficient funds create a failed occurrence and stop that schedule until it is resumed. Transfers use the `transfer` category and do not enter income, profit or expense calculations. Household and character histories read the same ledger. A transfer within a reporting group changes ownership/liquidity but not that group's consolidated net worth.

Household-to-character transfers do not imply shared ownership. For example, an allowance reduces household cash and increases the recipient's personal cash. The recipient's personal wealth is not added to household disposable cash.

### Employment history

`character.employmentHistory` stores dated job records independently of `character.professions`. Use `CharacterCommands.addEmploymentRecord()`, `updateEmploymentRecord()`, `endEmploymentRecord()`, `removeEmploymentRecord()`, and `getEmploymentHistory()`. The `EmploymentHistory` module provides convenience wrappers and dated salary calculations.

Records support concurrent jobs, repeat employment with the same employer, ended jobs, seasonal/casual work, hourly/weekly/monthly/annual pay, currency and notes. Hourly pay requires `hoursPerWeek`. Salary is prorated by the number of active days in the requested year. Foreign-currency salaries are reported as excluded rather than converted. Existing profession salary fields are retained and are not automatically migrated or counted as a permanent income stream. No historical employer, salary or date is inferred.


Do not create a generic household asset for a residence or enterprise share that is already represented by its canonical ResidenceSystem or Industry record. Duplicate asset IDs are ignored, but separate IDs cannot be reliably identified as the same real-world holding.


## Household Manager navigation icons

The six manager tabs are declared in `HouseholdManager.html` with `data-icon` keys on their `.manager-subtab-icon` spans. The page bootstrap must render those keys through the shared `window.getIcon()` helper from `js/core/icons.js` before syncing the active tab. If a new tab is added, use an existing key from `Icons` and add its ID to the tab roster in `js/tabs/household-manager-bootstrap.js`; do not insert emoji or hand-authored SVG into the page.


## Shared character-picker presentation

Character selection is provided by `js/selectors/modals-char-selector.js` and `CharacterPickerKit`. Residence owner character selection uses that shared selector directly. Household and residence staff candidate lists use the shared `HouseholdModals.renderStaffCandidates()` renderer; those rows now also call `CharacterPickerKit.badges()` so gender and deceased markers match the other character-selection surfaces. The staff renderer remains responsible for role eligibility, skill indicators, age, and selection state. These are staff-position-specific details and are not replaced by generic picker filters.
