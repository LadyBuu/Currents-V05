# Industry Module

**Location:** `js/industry/`

This README describes the Industry domain as implemented in the current source. It is the operational guide for developers and for manually inspecting or repairing industry data. The older `industry-doc.txt` is retained as historical/deep reference material; some paths and examples in it predate the current `js/industry/` layout, so always trust the executable source over an old documentation statement.

## What the module owns

Industry manages enterprises and enterprise types. It owns the enterprise catalogue, enterprise lifecycle, ownership records, leadership, workers, financial values, annual processing, and the industry-specific history needed to explain those changes.

It does **not** own:
- Characters, character identity, age, gender, or character status. Character data is read through the character domain.
- Households or household membership. Household data and membership changes belong to Household Manager.
- Places or location hierarchy. Place identity and parent/child relationships belong to Location Manager.
- The global storage format. Industry writes its canonical arrays through the existing storage/persistence boundary.
- Profession/role skill progression. Industry records employment and wages; it must not invent a second source of truth for a character's profession skill.

Industry can refer to a character, household, settlement, or state as an owner. Those references are IDs, not copied objects.

## Files and responsibilities

| File | Responsibility |
|---|---|
| `industry-constants.js` | Valid statuses, owner types, ownership types, field vocabularies, and domain constants. |
| `industry-economics.js` | Pure economic calculations such as annual profit and financial projections. |
| `industry-rules.js` | Validation and policy decisions. Commands call these rules before mutating state. |
| `industry-type-defaults.js` | Seed/default enterprise type definitions. |
| `industry-state.js` | Canonical in-memory enterprise/type catalogue, indexes, subscriptions, and integrity checks. |
| `industry-type-init.js` | Initialises default enterprise types when appropriate. |
| `industry-type-commands.js` | Write boundary for creating, updating, deleting, and persisting enterprise types. |
| `industry-types.js` | Read-only enterprise type facade. |
| `industry-migration.js` | Converts supported legacy enterprise records to the current canonical shape before hydration. |
| `industry-commands.js` | Write boundary for enterprise creation, edits, ownership, leaders, successors, workers, financial changes, demolition, rebuilding, and persistence. |
| `industry-queries.js` | Semantic reads and summaries by ID, owner, location, category, status, and ownership type. |
| `industry-processor.js` | Annual processing for one enterprise, all enterprises, or a location's enterprises. |
| `industry-view-models.js` | Prepares presentation-ready plain data for the UI. |
| `industry-ui-list.js` | Renders enterprise lists and wires list interactions. |
| `modals-industry.js` | Enterprise and enterprise-type modals. Gathers input and invokes commands; it does not directly persist domain data. |
| `industry-bootstrap.js` | Verifies dependencies/data shape, migrates, seeds types, hydrates state, runs integrity diagnostics, and exposes the `Industry` namespace. |

The page/tab shell that opens Industry Manager lives outside this directory. The domain modules are loaded by the application's existing script loader; do not add duplicate script tags or load a second copy of a domain file.

## Data storage

The canonical arrays are stored under:

```js
masterData.data.enterprises
masterData.data.enterpriseTypes
```

- `enterprises` contains enterprise records.
- `enterpriseTypes` contains reusable type definitions and their defaults.
- `IndustryState` hydrates these arrays into the runtime catalogue and maintains derived indexes.
- State mutations do not silently save themselves. Commands perform a mutation, and the command's persistence method writes the canonical data through the application's storage layer.
- Do not edit the runtime indexes directly. They are derived from the canonical arrays and are rebuilt by the state module.

The bootstrap validates that `masterData.data` exists and that the two catalogue properties are arrays when present. It runs migration before hydration, seeds default types, then runs the integrity diagnostic. Migration warnings and integrity failures are surfaced to the console; they should be investigated rather than ignored.

## Enterprise records

An enterprise is a durable historical record, not merely a currently open business. Status and lifecycle fields should describe what happened rather than deleting the record when it closes.

Common record concepts include:

- `id`: stable unique enterprise ID.
- `name`: display name.
- `typeId`: reference to an enterprise type in `enterpriseTypes`.
- `category`: category used by the type and UI.
- `status`: one of the domain's supported statuses (currently active, inactive, bankrupt, closed, or demolished).
- `ownerType` and `ownerId`: the owner reference. Owner types are character, household, settlement, state, or none.
- `ownershipType`: public or private. This is not interchangeable with `ownerType`.
- `locationId`: ID of the place where the enterprise operates. It must reference an existing place record, not a location name or a hierarchy display string.
- Financial values such as working wealth, debt, annual income, operating expenses, wages, aggregate payroll for unnamed employees, and equity valuation.
- Worker capacity and worker records, including named per-worker wage overrides.
- Leadership fields and leadership history.
- Founded/lifecycle dates, notes, and other domain-maintained history fields.

The exact required fields and defaults are enforced by `IndustryConstants`, `IndustryRules`, migration, and the command layer. The enterprise edit form exposes name, type, inherited category, ownership, operating location, status, founded year, financial values, worker capacity, and notes. Stable identity, creation timestamps, historical arrays, worker membership/wages, and leadership are edited through their dedicated workflows rather than overwritten as arbitrary JSON. When manually creating or repairing a record, inspect those files before assuming an optional field is safe to omit.

### Ownership is two separate concepts

`ownerType` identifies the kind of entity referenced by `ownerId`. `ownershipType` describes whether the enterprise is public or private.

Examples:
- A character-owned business uses `ownerType: "character"` and the character's ID.
- A household-owned business uses `ownerType: "household"` and the household's ID.
- A settlement-owned public enterprise uses `ownerType: "settlement"` and the settlement place ID.
- A state-owned public enterprise uses `ownerType: "state"` and the state place ID.
- An unowned enterprise uses `ownerType: "none"` and no owner ID.

Do not change only one of these fields when changing ownership. Use the relevant command so the ownership pair is validated together. A place ID used as an owner is not automatically the same thing as the enterprise's operating `locationId`.

## Enterprise types

Enterprise types are reusable templates. They provide category, display metadata, and default values such as base income, base workers, and other economic/operational defaults.

The type registry is managed through:
- `IndustryTypes` for reads.
- `IndustryTypeCommands` for create/update/delete and persistence.
- `IndustryTypeInit` for default seeding.

An enterprise references its type by `typeId`. The enterprise edit form can change the referenced type; the category displayed on an enterprise is derived from that selected type. Editing a type's category or defaults changes the shared type definition and therefore affects every enterprise using it. The enterprise details view provides a direct 'Edit type / category' action, with that shared effect made explicit. Renaming or editing a type should be done through the type commands. Before deleting a type, check whether enterprises still reference it; the rule layer is responsible for preventing invalid references.

## Location hierarchy and dropdown behaviour

Every Industry location picker must follow the application's normal parent-to-child hierarchy. A user should choose a root location first, then a child of that selected location, and continue down the tree. A child from an unrelated branch must never appear in the next dropdown.

The enterprise creation form and public-owner place picker use the cascading selector in `modals-industry.js`:
1. The first dropdown contains root places (places without a parent).
2. Selecting a place reveals only its direct children.
3. Changing an earlier level discards all selections below that level.
4. The saved value is the deepest selected place ID.
5. A prefilled `locationId` is expanded back into its parent path when the creation form is initialised.

The generic `buildLocationDropdown()` helper in `js/selectors/locationDropdown.js` is intentionally a flat list of all places. It is useful for contexts that explicitly need a flat catalogue, but it is **not** the correct control for a hierarchy-sensitive Industry form. Do not replace the Industry cascade with that helper.

The place picker used for a settlement/state owner also presents the hierarchy. It currently permits choosing a place at any depth; the owner type selected by the user determines whether the chosen place is stored as a settlement or state owner. If the application later adds location-scope restrictions to owner selection, implement them through canonical location types rather than hard-coded display-name matching.

## Character and household selectors

Character selection must use the shared `window.openCharacterSelector` implementation (with `openUnifiedCharacterSelector` retained only as a compatibility fallback in the module adapter). Do not build native `<select>` lists of characters, use browser prompts, or create a second character-picker UI.

Current Industry character-selection flows:
- Selecting a character owner during enterprise creation.
- Appointing an enterprise leader.
- Appointing an enterprise successor.
- Adding a worker to an enterprise.

These flows route through the local `_openCharSelector()` adapter, which calls the shared selector with the normal filters. The adapter centralises the call shape; it does not own character filtering or character data.

Household ownership uses the shared `window.openHouseholdSelector`. Do not replace it with a custom household dropdown.

When adding a new character-selection flow:
1. Call `_openCharSelector(title, callback)`.
2. Treat the returned character as a selection projection, not a mutable character record.
3. Store the character ID in the enterprise record.
4. Use Industry commands for the mutation and persistence.
5. Do not copy character attributes into Industry as a second authority.

## Leadership and workers

Leadership is separate from the worker roster. The enterprise stores the current leader/successor references and a leadership history so previous appointments remain visible after replacement or death.

- Appointing a leader goes through `IndustryCommands.setEnterpriseLeader()`. The Industry leader selector can explicitly include deceased characters for historical appointments; the command requires the explicit `allowDeceased: true` option for that case. Successor selection remains living-only.
- Setting a successor goes through `IndustryCommands.setEnterpriseSuccessor()`.
- Worker addition/removal and wage changes go through the corresponding worker commands.
- The UI checks for duplicate workers before attempting to add one.
- Character death does not justify deleting historical employment or leadership information. Preserve the reference/history and use the domain's lifecycle handling.

Do not directly rewrite leadership history or worker arrays from a modal. Commands own validation, side effects, and persistence.

## Employment history

The active payroll roster and employment history are separate records:

- `workerList` and `workerWages` contain current employees only.
- `employmentHistory` stores each employment period with `characterId`, a name snapshot, `startYear`, `endYear`, `status`, `reason`, and the last recorded wage.
- Hiring creates a new active employment period. Removing a worker closes the active period with status `left` by default. A worker can be rehired later; this creates another period rather than overwriting the old one. For employees already on the roster before this feature was introduced, the system records an unknown (`null`) start year rather than inventing one when they leave or die.
- Annual processing reconciles deceased workers. It removes them from the active payroll roster and closes their employment period as `deceased`, using the character's recorded death year when available.
- Wage changes update the wage snapshot on the active employment period.

The supported former-employment statuses currently include `left` and `deceased`. The history is retained when a character dies or leaves. Do not delete an employment-history entry to correct a mistake; use a dedicated correction workflow if one is added later.

## Shareholders and dividends

Shareholders are independent of the enterprise's existing legal/controlling owner and its leader. An enterprise may therefore have a character or household as its controlling owner while also recording multiple character and/or household shareholders.

Canonical fields:

- `shareholders`: active holdings, each with `holderType` (`character` or `household`), `holderId`, positive `shares`, and acquisition/update year metadata.
- `shareHistory`: acquisition, share-count changes, and removal events. Removing a holder does not erase the past holding.
- `dividendHistory`: each recorded dividend payment, including year, holder, shares, and amount.

The displayed ownership percentage is each holder's shares divided by the sum of all active shareholder shares. There is no fixed authorised share count: adding or changing a holding changes the total issued shares and therefore recalculates percentages. The shareholder command sets a holder's total share count; it does not add to the existing count.

### Profit distribution

When annual processing produces positive profit and the enterprise has shareholders, profit is distributed year by year to the shareholders who held the shares in that year. The processor reconstructs historical holdings from `shareHistory`, so a later investor does not receive dividends for years before acquiring shares. Amounts are rounded down to cents during each year's allocation and any remaining cents are assigned to the final shareholder so the year's payment exactly matches that year's distributable profit. If several years are processed together, each year's dividend is recorded separately.

- Character dividends increase the character's personal `wealth` balance.
- Household dividends increase the household's `wealth` balance.
- The total dividend is deducted from enterprise wealth in the same annual transaction. It is not both retained by the company and credited to shareholders.
- Losses do not produce dividends. A shareholder is never charged personally for an enterprise loss.
- If an enterprise has never had shareholders, the existing household-owner profit/loss transfer behaviour remains unchanged. If all shareholders have since exited, historical profits are paid according to the ownership history and any year with no shareholders retains its profit in the enterprise.
- Enterprise financial updates, dividend recipient balances, and dividend history are committed together through the cross-domain transaction. A failed recipient write or persistence step rolls back the transaction rather than leaving a partial distribution.

Character personal balances use the character-owned `wealth` field. Existing characters without a stored value are treated as having a zero balance until a transaction credits them. Household balances continue to use HouseholdCommands, the owning domain's sanctioned write path.

Shareholders can be managed from Enterprise Details. Use the shared character selector (including deceased characters for historical holdings) or shared household selector. Existing holdings can be changed, removed, or transferred to another character/household. A transfer records both sides under one transfer ID, allowing the historical ownership reconstruction to reverse it correctly. This supports deliberate inheritance: select the deceased shareholder, transfer the desired shares to the heir or estate household, and the next annual dividend follows the new holding. Past dividend payments remain recorded if a shareholder is removed or dies.


### Share transfers and inheritance

Use `IndustryCommands.transferShares(enterpriseId, fromType, fromId, toType, toId, shares, options)` to move an existing holding. Supported holder types are `character` and `household`. The source must own enough shares, the destination must be a valid holder, and the requested amount must be a positive valid share quantity. This is a transfer, not a second share issue: the transferred quantity leaves the source and enters the destination, so the enterprise's total issued shares do not increase.

A successful transfer writes two linked history events:
- A transfer-out event for the previous holder.
- A transfer-in event for the new holder.

Both events carry the same `transferId`. Keep that identifier intact. The annual processor uses the paired events to reconstruct who owned the shares during each historical year. Editing only one side of a transfer, or inventing a transfer ID, can make past dividend allocation incorrect.

The shareholder manager's Transfer action is the normal UI path. It supports character-to-character, character-to-household, household-to-character, and household-to-household transfers. This can be used to record an inheritance manually; the application does not infer a legal heir or automatically transfer a deceased person's shares.

For manual inspection, a transfer history entry includes the holder identity, share quantity, year/action metadata, and the shared transfer ID. Do not edit `shareHistory` directly to perform a transfer. Use `transferShares` so both holdings and both history entries are changed together.

### Annual dividend transaction contract

The annual processor calculates the period and builds the complete annual transition result. `IndustryCommands.applyAnnualProcessing(enterpriseId, result, options)` is the command boundary that validates and commits it. Do not call it with a hand-built partial object containing only wealth or dividend fields: the validator requires the complete annual transition payload produced by the processor.

Dividend credits span Industry and the recipient's owning domain:
- Enterprise wealth and dividend history are written by Industry.
- Character wealth is written through the character domain.
- Household wealth is written through HouseholdCommands.

These writes are coordinated as one cross-domain transaction. Recipient balance notifications are deferred until commit; a failed write must roll back the enterprise and recipient changes rather than leaving a partial dividend. Annual batch processing queues those side effects until the batch transaction has committed.

The 100% payout policy applies to positive distributable annual profit when there are historical/current shareholders for that year. The processor reconstructs each year's ownership before allocating the payment. If a year has no shareholders, that year's profit remains in the enterprise. Losses do not create negative dividends or shareholder debt.

## Annual processing and financial data

`IndustryEconomics` contains pure calculations. `IndustryProcessor` coordinates annual processing and delegates record changes to `IndustryCommands`.

Available processing scopes include:
- One enterprise.
- All enterprises.
- Enterprises belonging to a location.

The processor should be used instead of manually calculating profit, wages, or annual financial changes in a UI handler. Processing options and result shapes are defined in `industry-processor.js`; inspect that source before adding a new annual-processing caller.

Financial edits and financial processing are different operations:
- Editing a financial field records a user-entered correction/update.
- Annual processing calculates the period's results and applies them through the command layer.

## Enterprise lifecycle

The command layer supports more than simple create/edit/delete. Current lifecycle operations include:
- Create and update enterprise.
- Delete an enterprise when deletion is appropriate.
- Convert/create public enterprises.
- Change leader and successor.
- Add/remove workers and update wages.
- Apply annual processing results.
- Update wealth and debt.
- Demolish and rebuild enterprises.
- Resolve owner death according to the selected action.

Prefer a lifecycle command over direct status assignment. For example, demolition/rebuilding and owner-death resolution may update more than one field or history record. A direct JSON edit can leave those related fields inconsistent.

Deletion is destructive. For historical simulation, closure, bankruptcy, demolition, and ownership succession are usually more appropriate than deleting a record.

## Module API map

Use the narrowest public API that matches the task:

| Need | API |
|---|---|
| Read one/all enterprises | `IndustryQueries.getEnterprise()`, `getAllEnterprises()` |
| Filter by owner/location/type/status | `IndustryQueries` query functions |
| Read enterprise summary/statistics | `IndustryQueries.getEnterpriseSummary()`, `getEnterpriseStatistics()` |
| Create/update/delete enterprise | `IndustryCommands` |
| Manage leader/successor/workers | `IndustryCommands` |\n| Add/change/remove a holding | `IndustryCommands.setShareholder()`, `removeShareholder()` |\n| Transfer shares between holders | `IndustryCommands.transferShares()` |\n| Commit annual financial/dividend result | `IndustryProcessor` → `IndustryCommands.applyAnnualProcessing()` |
| Persist enterprise changes | `IndustryCommands.persist()` |
| Read enterprise types | `IndustryTypes` |
| Manage enterprise types | `IndustryTypeCommands` |
| Persist type changes | `IndustryTypeCommands.persist()` |
| Calculate annual economic values | `IndustryEconomics` |
| Process annual results | `IndustryProcessor` |
| Render UI data | `IndustryViewModels`, `IndustryUIList` |
| Initialise/reinitialise the domain | `IndustryBootstrap.init()`, `IndustryBootstrap.reinit()` |

The `window.Industry` namespace is exposed after successful bootstrap and groups the main domain modules. The individual globals remain the implementation's established public surface.

## Safe manual JSON editing

Manual editing is for recovery and advanced data maintenance. Prefer the command/UI path because commands validate references and keep related history consistent.

### Before editing

1. Export or otherwise back up the complete project data.
2. Work on a copy, not the only copy.
3. Identify the canonical enterprise record in `masterData.data.enterprises`.
4. Check the referenced enterprise type, character, household, and place IDs.
5. Read the relevant validation in `industry-rules.js` and command logic in `industry-commands.js`.
6. Do not edit derived runtime indexes or duplicate data in unrelated domains.

### JSON validity rules

- Use double quotes around JSON property names and string values.
- Do not leave trailing commas.
- Use `null` for an explicitly empty reference, not the strings `"null"` or `"undefined"`.
- Use numbers for numeric fields, not quoted number strings.
- Every object and array must have matching braces/brackets.
- IDs must be unique where the domain expects unique records.
- References must point to records that actually exist.
- Keep the complete JSON document valid. A valid fragment pasted into an invalid surrounding document is still invalid JSON, a distinction computers remain annoyingly strict about.

Example of the *shape* of an enterprise record (illustrative only; confirm required fields/defaults in the current command and constants source before inserting it):

```json
{
  "id": "enterprise-example",
  "name": "Example Mill",
  "typeId": "enterprise-type-example",
  "status": "active",
  "ownerType": "character",
  "ownerId": "character-example",
  "ownershipType": "private",
  "locationId": "place-example",
  "notes": ""
}
```

This is not a guaranteed complete record. The command layer may require additional fields and initialise operational/history fields. Do not paste this example as a production record without checking the current schema.

### Editing a location or owner reference

- `locationId` must be a real place ID.
- The selected place should be the intended deepest location in its hierarchy.
- `ownerId` must match `ownerType`: character ID, household ID, settlement place ID, or state place ID.
- `ownerType: "none"` should not retain a stale owner ID/name.
- Do not store a hierarchy string such as `"Country → Region → Town"` in an ID field.
- Do not use a place's display name as its ID.

### Editing workers and leadership

Workers and leadership are related to character IDs and may have historical fields. Do not guess the worker-entry or leadership-history schema. Inspect the current record and the matching command implementation, then use the UI/command path whenever possible. A character being deceased does not mean historical employment or leadership should be erased.

### Validate after a manual edit

1. Parse the edited file with a strict JSON parser.
2. Reload the project so Industry migrates/hydrates the canonical arrays.
3. Inspect the console for migration warnings and integrity errors.
4. Open the affected enterprise and check owner, location, type, status, workers, and leadership.
5. Run the relevant tests before committing the data change.

A local syntax-only check with Node can be run against a standalone JSON file:

```sh
node -e "JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')); console.log('Valid JSON')" path/to/file.json
```

This checks syntax only. It does not validate IDs, domain rules, or cross-domain references.

## Troubleshooting

**An enterprise is missing after reload**
- Check that it is in `masterData.data.enterprises`.
- Check that the array is valid JSON and that the record has a unique ID.
- Check bootstrap migration/integrity warnings.
- Check whether a filter (owner, location, category, status) is hiding it.

**A type is missing or the enterprise has an unknown type**
- Check `enterpriseTypes` and the enterprise's `typeId`.
- Check type initialisation and migration logs.
- Do not create a second type with a duplicate ID to work around a broken reference.

**A location picker shows unrelated places**
- It must use the Industry cascade, not `buildLocationDropdown()`.
- Check that each place's `parentId` references its actual parent.
- Check that the selected place ID still exists.

**A character picker is inconsistent**
- Route the flow through `_openCharSelector()` and the shared `openCharacterSelector`.
- Do not add a native character `<select>` or custom list.
- Check the shared selector's filters if a valid character is hidden.

**A save reports an error**
- The command may already have applied the in-memory mutation while persistence failed. Follow the error message, do not blindly repeat a non-idempotent operation, and verify the current in-memory record before retrying.
- Persist through the relevant command module; do not write directly to storage from a modal.

## Developer checklist

When changing Industry:
- [ ] Keep state changes in `IndustryCommands` or `IndustryTypeCommands`.
- [ ] Keep policy/validation in `IndustryRules`.
- [ ] Keep pure calculations in `IndustryEconomics`.
- [ ] Keep semantic reads in `IndustryQueries`.
- [ ] Keep annual orchestration in `IndustryProcessor`.
- [ ] Keep presentation preparation in `IndustryViewModels`.
- [ ] Use the shared character and household selectors.
- [ ] Use the cascading location hierarchy for hierarchy-sensitive place selection.
- [ ] Persist once after a successful batch of mutations.
- [ ] Preserve employment, ownership, share-transfer, dividend, and leadership history unless the user explicitly requests permanent deletion.\n- [ ] Use `transferShares()` for transfers; never edit only one side of a transfer history.\n- [ ] Let `IndustryProcessor` produce the complete annual transition payload; do not hand-build a partial annual result.
- [ ] Update tests and this README when public behaviour or data shape changes.


## Payroll and shareholder distributions

Annual operating profit is calculated as annual income minus operating expenses and total payroll. Payroll has three parts:

- `workerList` identifies employees represented by character records.
- `workerWages` optionally overrides the enterprise's `wages` base annual wage for each named employee.
- `otherPayroll` records aggregate payroll for employees who are not represented as individual characters. It is included in total wages and must not be duplicated in `expenses`.

This lets a business retain a realistic total workforce without inventing dozens of character records. `wages` remains the base annual wage for a named worker who has no override; it is not the total company payroll.

`dividendPayoutRate` is the fraction of positive annual net profit distributed to shareholders. It is a number from 0 to 1; older records default to 1 to preserve their previous full-distribution behaviour. Dividends are divided among the shareholders who held shares in each processed year, in proportion to their share counts. The undistributed profit remains in enterprise working wealth. A company with no shareholder records retains the existing household-owner profit-transfer behaviour.

For example, a company with €700,000 annual net profit and a payout rate of 0.30 distributes €210,000 and retains €490,000. With 70/30 shareholdings, the dividend is €147,000 to the 70-share holder and €63,000 to the 30-share holder.

## Source of truth

For exact field requirements and behaviour, use the current executable files in this directory, especially:
- `industry-constants.js`
- `industry-rules.js`
- `industry-state.js`
- `industry-commands.js`
- `industry-queries.js`
- `industry-processor.js`
- `modals-industry.js`
- `industry-bootstrap.js`

This README explains the architecture and safe operating procedures. It does not override validation implemented in code.


## Enterprise equity valuation and personal wealth

Enterprise cash and market valuation are separate concepts:

- `wealth` is the enterprise's own operating/working balance.
- `debt` is the enterprise's outstanding liability.
- `income`, `expenses`, wages and annual profit describe operations.
- `estimatedValue` is the estimated **equity value** attributable to shareholders, after enterprise debt.
- `valuationCurrency`, `valuationMethod`, `valuationYear`, and `valuationHistory` describe the valuation record.

Use `IndustryCommands.setEnterpriseValuation(enterpriseId, estimatedValue, options)` to record a valuation. The Enterprise Details modal exposes this through **Set valuation**, including the current value and valuation history. Options accept `year`, `method`, `currency`, and `notes`. The command validates the non-negative finite value, records the previous value and new equity value in `valuationHistory`, updates the current valuation fields, and publishes the normal enterprise update event.

Do not put market value into `wealth`, and do not subtract enterprise debt from `estimatedValue` when calculating shareholder wealth. The stored valuation is already equity value. Subtracting debt again would count it twice.

WealthSystem calculates each holder's interest as:

`enterprise estimatedValue × holder shares ÷ total current shares`

When shareholder records exist, they are authoritative for equity distribution. If there are no shareholder records, the enterprise's canonical character/household owner is treated as holding 100% of the equity for net-worth reporting. Enterprises without a valuation are omitted from business net worth rather than being assigned a made-up value from cash, debt or annual revenue.

Assets held inside an enterprise may be recorded with `ownerType: "enterprise"` in `householdAssets` for separate asset-level records, but they are not added again to shareholder net worth. They are presumed to be reflected in the enterprise equity valuation. Do not also create a personal asset for a shareholding already present in `shareholders`.

See [Character Economy and Consolidated Wealth](../character/economy-README.md) for the cross-domain calculation, ownership and double-counting rules.


## Currency

Enterprise financial amounts and equity valuations are denominated in the application's sole supported currency, `G`. `valuationCurrency` and valuation-history currency fields are persisted as `G`; the valuation editor displays a fixed, read-only G value. Storage schema v7 migrates legacy currency codes while preserving numeric values and retaining the former code in `legacyCurrency`. No exchange-rate conversion is performed.
