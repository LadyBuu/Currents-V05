# Character Economy and Consolidated Wealth

**Character Manager tab:** `js/tabs/character-economy-tab.js`  
**Personal cash and payment ledger:** `js/character/character-economy.js`  
**Asset registry and net-worth calculations:** `js/economy/wealth-system.js`

The three modules have separate responsibilities. Character Economy owns personal cash, bank accounts and one-time transactions. WealthSystem owns separately identified assets and calculates derived wealth across characters, households and explicitly selected family groups. ResidenceSystem and Industry remain the source of truth for property and enterprise ownership.

## Financial semantics

These figures are deliberately distinct:

- **Character cash (`characters[].wealth`):** money held outside bank accounts.
- **Bank balances:** the sum of open personal bank accounts.
- **Liquid wealth:** character cash plus open bank balances.
- **Household cash (`households[].wealth`):** the household's own liquid balance. It is not the household's net worth.
- **Enterprise working wealth (`enterprises[].wealth`):** money held by the business. It is not the business's valuation.
- **Enterprise debt (`enterprises[].debt`):** the business's liability.
- **Enterprise equity valuation (`enterprises[].estimatedValue`):** the estimated value attributable to shareholders after enterprise debt. Shareholder calculations use this figure directly and do not subtract enterprise debt again.
- **Net worth:** total assets minus liabilities.

Net worth is calculated when requested. It is not stored as a manually editable balance.

## Canonical storage

The following collections live in `masterData.data`:

| Collection | Meaning |
|---|---|
| `characterBankAccounts` | Character-owned bank accounts. |
| `characterFinancialTransactions` | One-time income, expenses, transfers, deposits, withdrawals and compensating reversals. |
| `householdAssets` | Independently identified assets owned by a character, household, enterprise, or separately named legal entity. The collection name is historical/conventional; it is not limited to household owners. |
| `residences` | Canonical property records. Never duplicate a residence in `householdAssets`. |
| `enterprises` | Canonical enterprise records, including shareholder holdings and valuation history. Never create a second asset record for shares already represented in `shareholders`. |

### Asset record

An asset contains:
- Unique `id`, `name`, and supported `type`.
- `ownerType` and `ownerId`; optional `ownerName` for a named external legal entity.
- `estimatedValue`, `currency`, and optional annual income (`incomeAnnual`).
- `acquiredYear`, `acquisitionHistory`, `valueHistory`, `ownershipHistory`, and `disposalHistory`.
- `status` (`active` or `disposed`), disposal year/value, valuation method, and notes.

Supported types include investment portfolios, private-company interests not represented by Industry shareholders, listed shares, funds, bonds, deposits, agricultural land, non-residence property, valuable possessions, and other assets.

Do not enter a residence here. Do not duplicate an Industry shareholder position here. The residence and enterprise domains already preserve their own ownership and history.

## Asset lifecycle

Use `window.WealthSystem` rather than editing the collection directly:

- `createAsset(input)`: validates owner, type, value, currency and acquisition year; creates initial acquisition, valuation and ownership history.
- `updateAsset(assetId, updates)`: edits descriptive/annual-income fields and appends a value-history entry when the estimated value changes.
- `transferAsset(assetId, ownerType, ownerId, options)`: changes legal ownership and records the previous and new owner in history.
- `disposeAsset(assetId, options)`: marks an asset disposed and records the year, disposal value and reason. It does not erase the asset.
- `getAsset(assetId)`, `getAssets(filters)`: return detached copies.
- `validateIntegrity()`: checks IDs, owner references, numeric values and required history arrays.

Supported asset owner types:
- `character`: must reference an existing character.
- `household`: must reference an existing household.
- `enterprise`: must reference an existing enterprise. Assets held inside a business are not separately attributed to shareholders; they are presumed to be reflected in the enterprise's equity valuation.
- `legal_entity`: requires an owner name and stable owner ID. This is an external legal entity reference, not a separately managed legal-entity registry. Its assets are not automatically attributed to a character or household.

## Net-worth calculations

Public APIs:

- `WealthSystem.getCharacterNetWorth(characterId, options)`
- `WealthSystem.getHouseholdNetWorth(householdId, options)`
- `WealthSystem.getFamilyNetWorth(householdIds, options)`
- `WealthSystem.calculateNetWorth({ type, id | householdIds }, options)`

Each returns `{ success, summary }`. The summary separates:
- `liquidWealth`
- `propertyWealth`
- `investmentWealth`
- `businessHoldings`
- `otherAssets`
- `totalAssets`
- `totalLiabilities`
- `netWorth`

It also returns the included asset, property, business-interest and liability records used to calculate the result.

### Character scope

Includes the character's cash, open bank balances, individually owned assets, personally owned residences, personal debt from `characters[].debt` (new characters default to zero), and the character's recorded enterprise shareholdings.

### Household scope

Includes household cash/debt plus the personal cash, open bank balances and individually owned assets of its current living family members (staff and deceased members are excluded). It also includes residences owned by the household or those members, and enterprise equity held directly by the household or its members.

This is a consolidated view only. It does not change legal ownership or transfer a member's money/assets into the household. The household's own balance remains a separate line inside liquid wealth.

### Family scope

A family calculation requires an explicit array of household IDs. It consolidates the selected households and the union of their recorded members. The calculator does not guess family membership from surnames, character relationships or household names. Pass the exact household IDs that define the family group.

### Double-counting rules

- A residence is read from `residences` once by residence ID. It is not copied into `householdAssets`.
- If a household member owns a residence personally, it contributes to the consolidated household view without changing the owner.
- If an enterprise has shareholder records, the calculator uses the current shares divided by total current shares and multiplies by `estimatedValue`.
- If an enterprise has no shareholder records, its estimated equity value is attributed to its canonical character/household owner, if that owner is in scope.
- Enterprise debt is not subtracted from shareholder equity a second time. `estimatedValue` is already an equity valuation.
- Enterprise working wealth, revenue and profit are not substitutes for valuation.
- Assets owned by an enterprise or external legal entity are not also added to an individual's or household's assets.

### Currency limitations

There is no exchange-rate service. Calculations use the requested currency (default EUR) and include matching-currency bank accounts/assets. Assets in other currencies are returned in `excludedOtherCurrencies` and are not silently converted. Residence values and legacy cash/debt balances have no currency field; they are interpreted in the requested reporting currency. Use consistent currency units within a project until conversion support exists.

## Personal bank accounts and one-time payments

`characters[].wealth` remains cash on hand. Accounts are stored in `characterBankAccounts`; payment history is stored in `characterFinancialTransactions`.

The Character Economy tab supports:
- Creating zero-balance bank accounts.
- Recording personal liabilities through the Character Economy tab; `characters[].debt` is a non-negative finite balance and is subtracted from net worth.
- Income and expenses.
- Character-to-character payments.
- Cash deposits and bank withdrawals.
- Reversing a payment through a compensating ledger entry.
- Closing an account only when its balance is zero.

A character uses one currency for cash and bank accounts. Mixed-currency transfers are rejected because conversion is not supported. Never delete a transaction to correct it; record a reversal.

## Enterprise valuation

Use `IndustryCommands.setEnterpriseValuation(enterpriseId, estimatedValue, options)`.

Options: `year`, `method`, `currency`, and `notes`.

The command stores:
- `estimatedValue`: current equity value.
- `valuationCurrency`
- `valuationMethod`
- `valuationYear`
- `valuationHistory`: previous/current values, date, method, currency, equity basis, notes and timestamp.

A valuation is independent of enterprise cash, debt, revenue and annual profit. The shareholder net-worth calculation multiplies the equity value by the holder's share percentage.

## Manual JSON editing and validation

- Back up the full project before editing.
- Keep IDs unique and all owner references valid.
- Use numeric values for money and years; use integer years.
- Keep all history fields as arrays, even when empty.
- Do not duplicate residences or Industry shareholdings in `householdAssets`.
- For an asset transfer, update both the current owner and `ownershipHistory`; the supported API does this together.
- For a disposal, retain the record and set `status: "disposed"` with disposal metadata; use the API rather than deleting it.
- For enterprise valuation, retain the full `valuationHistory`. Do not change `wealth` or `debt` to represent market value.
- For bank payments, preserve the original transaction and add a reversal.

Storage schema version 6 declares `householdAssets` in both the default factory and normalizer whitelist. Older saves receive an empty asset array; existing character, household, residence and enterprise records are not rewritten by this migration.

After manual repairs, reload the project and run the domain integrity checks plus the test suite. Valid JSON alone does not guarantee valid cross-domain references.

## Load order

Load `js/economy/wealth-system.js` after Character, Household, ResidenceSystem and Industry query/state modules have loaded, and before tabs that consume it. Character Manager loads it before `character-economy.js` and the Economy tab. Household Manager loads it after Industry bootstrap and before the Holdings tab.


## Residence rent and education tuition

Household annual finances include rent derived from dated ResidenceSystem rental agreements. Rent is calculated for the specific year being processed, not from a timeless current-rent field.

- Tenant agreements may include multiple character and/or household tenant parties with percentage-based rent shares.
- A character tenant's rent is charged to the character's resolved financial household. A household tenant is charged to that household.
- The landlord is optional. If no landlord is recorded, tenant rent remains an expense but no landlord income is fabricated.
- When a landlord is present and resolvable, the corresponding rent income is attributed under the residence/household finance rules.
- Rent agreement history defines the obligation period. Rent payment history is an audit record and must not be added as another expense on top of the annual rent calculation.

Education tuition follows a different timing model:

- Enrolment-year tuition is charged by EducationCommands.enrollStudent.
- Continuing students are charged for each subsequent academic year by EducationAnnual.processAnnualEducation(year), including the final year before auto-graduation.
- Tuition is debited immediately through HouseholdEconomy.trackTuitionExpense.
- The household tuition transaction ledger is idempotent by institution, student and year. Rerunning annual education must not debit the same tuition twice.
- Student tuitionPayments and household tuitionExpensesHistory are audit/history records. They are not additional annual expense inputs.
- Public-school tuition and applicable waivers are not charged. Missing payer/payment failure is reported; the student remains enrolled.

The household annual economy also guards against processing the same year twice. When investigating a missing or duplicated balance change, inspect the year-specific rent totals, annual processed-year markers, tuition transaction ledger, and tuition payment history before making any manual wealth adjustment. See [Residence Subsystem](../households/residences-README.md) and [Education Module](../education/README.md).


## Unified transfers and employment history

Character-to-character payments recorded from the Character Economy tab now route through `RecurringPayments.transfer()` and are stored in the shared `masterData.data.financialTransfers` ledger. The personal transaction history merges these entries with legacy external income/expense records. Household-side history is available through `HouseholdEconomy.getFinancialTransfers()` and the Household Economy tab. A transfer is labelled as a transfer, not income or profit. Reversals create linked counter-transfers and can be performed only once.

Household-to-character and household-to-household transfers use the same `RecurringPayments` API. A household-to-member allowance reduces household-owned cash and credits the member's personal cash or selected bank account. It does not make the member's money spendable by the household. See [Economy System](../economy/README.md) for schedule fields, atomic processing, idempotency, failed payments, transfer history and manual JSON validation.

Actual jobs are stored separately in `character.employmentHistory`; professions remain occupational definitions. Use `CharacterCommands.addEmploymentRecord()`, `updateEmploymentRecord()`, `endEmploymentRecord()`, `removeEmploymentRecord()`, and `getEmploymentHistory()`, or the `EmploymentHistory` facade. Multiple simultaneous jobs and repeat periods with the same employer are separate records. Annual income is calculated from active dates and pay frequency. A salary is not accepted without an explicit currency and pay frequency. Existing profession salary fields are retained but are no longer treated as indefinite salary streams. They are not auto-migrated because an employer, end date, pay frequency or salary may not be historically known.


## Historical personal bank balances

New bank accounts created through `CharacterEconomy.addBankAccount()` record a zero opening balance and the account's opening year. `CharacterEconomy.getFinanceAtYear(characterId, year)` reconstructs the bank balance from dated personal payment and shared transfer records, then verifies that the complete recorded event total reconciles to the account's current balance. If the opening baseline is missing, an event has no valid year, or the ledger does not reconcile, the bank balance is reported as unknown.

Legacy accounts without an explicit opening baseline are not backfilled from their current balance. Historical personal cash and personal debt also remain unknown until their own dated balance/repayment histories exist. `WealthSystem` may include a verified historical bank balance, but it still returns incomplete historical net worth while cash or debt sources are unknown.
