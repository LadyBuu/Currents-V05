# Economy: consolidated wealth, transfers and employment

The reporting and transfer services in `js/economy/` span the character and household domains. This guide is kept centrally under `docs/modules/economy/`. These services do not merge ownership records. They calculate consolidated views and move balances only through explicit transfer commands.

## Ownership model

| Value | Meaning | Spending authority |
|---|---|---|
| `households[].wealth` | Cash owned by the household | Household operations |
| `characters[].wealth` | Cash held personally by a character | That character |
| `characterBankAccounts[].balance` | Character-owned bank money | That character |
| `households[].debt` / `characters[].debt` | Liabilities belonging to the named owner | Not cash |
| `householdAssets` | Registered assets with explicit owner type and ID | Not automatically liquid |
| Residence ownership | Canonical residence records | Residence domain |
| Enterprise equity | Enterprise valuation and shareholder records | Industry domain |

A household's consolidated net worth is a reporting scope, not a transfer of title. Member cash and personal assets contribute to the consolidated figure while remaining personally owned. Household annual expenses, trades, operational cash flow and bankruptcy continue to use household-owned funds. Personal bank balances are not household disposable cash.

## WealthSystem

Source: `wealth-system.js`.

APIs: `calculateNetWorth(scope, options)`, `getCharacterNetWorth(id, options)`, `getHouseholdNetWorth(id, options)`, `getFamilyNetWorth(householdIds, options)`, `getAssets(filters)`, `createAsset(input)`, `updateAsset(id, updates)`, `transferAsset(id, ownerType, ownerId, options)`, `disposeAsset(id, options)`, and `validateIntegrity()`.

Household calculations read current membership through `HouseholdQueries.getHouseholdMembers(householdId, {referenceYear})`. Staff, missing characters, people who had not yet joined, and people already deceased in the requested year are excluded. Former members are not included in a current household calculation. Family calculations require an explicit household ID list and deduplicate people who appear in multiple selected households.

All monetary values in the application use the single currency `G`. The shared contract and formatter live in `js/core/currency.js`; new records and calculations reject other currency codes. The summary exposes householdCash, memberCash, memberBankBalances, personalLiquidWealth, householdDebt, memberDebt, householdOwnedAssetValue, memberOwnedAssetValue, householdOwnedPropertyValue, memberOwnedPropertyValue, householdEnterpriseEquity, memberEnterpriseEquity, totalAssets, totalLiabilities, netWorth and excludedOtherCurrencies. Currency values are not converted. Enterprise valuation is treated as equity value after enterprise debt, so debt must not be subtracted a second time from shareholder equity. Do not also create a generic household asset for a residence or enterprise share that is already represented by its canonical ResidenceSystem or Industry record; duplicate asset IDs are ignored, but separate IDs cannot be reliably identified as the same real-world holding.

## HouseholdEconomy integration

Source: `../households/household-economy.js`.

- `getHouseholdWealth(id)` remains the actual household cash balance.
- `getHouseholdDisposableCash(id)` currently returns that same household cash balance.
- `getHouseholdNetWorth(id, options)` delegates to WealthSystem.
- `getHouseholdFinancialSummary(id, options)` returns an ownership-aware breakdown.
- `calculateMemberEmploymentIncome(id, year)` reports member salaries from dated jobs without treating them as shared household cash.
- `calculateAnnualIncomeBreakdown(id, options)` separates household-owned income from member employment income.
- `getHouseholdEconomicTier(id, options)` classifies consolidated net worth.
- `getFinancialTransfers(id, filters)` reads the household side of the transfer ledger.

Annual operating calculations do not use consolidated net worth or member-owned salaries as spendable household cash. `calculateAnnualIncome()` excludes member employment income by default; `includeMemberEmployment: true` is an explicit reporting-only opt-in. Use `calculateMemberEmploymentIncome()` or `calculateAnnualIncomeBreakdown()` to inspect salaries separately. Transfer ledger entries are not income, profit or expenses. The Household Economy tab shows consolidated net worth and ownership breakdown separately from household cash and annual cash flow.

## RecurringPayments

Source: `recurring-payments.js`.

Canonical top-level collections in `masterData.data`:

- `recurringPayments`: payment instructions and next-due state.
- `financialTransfers`: paid and failed transfer occurrences, including one-off transfers.

A recurring payment contains an ID, payer and recipient types/IDs (`character` or `household`), amount in G, frequency (`weekly`, `monthly`, `annual`), start date, optional end date, next due date, category and status (`active`, `paused`, `completed`, `failed`). Optional fields include source/destination character bank account IDs, description and notes. Household balances are held in `households[].wealth`; no household bank-account system is implied.

A transfer occurrence stores its ID, optional recurring payment ID and occurrence key, payer and recipient, amount/currency, paid date/year, source/destination account IDs, category, description, status (`paid` or `failed`), failure reason, reversal links and timestamp.

APIs: `transfer(input)`, `createRecurringPayment(input)`, `updateRecurringPayment(id, updates)`, `pauseRecurringPayment(id)`, `resumeRecurringPayment(id)`, `completeRecurringPayment(id)`, `processDuePayments(asOfDate, options)`, `getRecurringPayments(filters)`, `getTransfersForParty(type, id, filters)`, `reverseTransfer(id, reason)`, and `validateIntegrity()`.

Every paid occurrence uses `CrossDomainTransaction` to validate, snapshot, debit the payer, credit the recipient, append the ledger entry and persist once. A failed save rolls the in-memory balances and ledger back. The occurrence key `scheduleId|dueDate` prevents duplicate payments on retries/reloads. Insufficient funds create a failed ledger occurrence and set the schedule to failed; no money is created.

Transfers are never recorded as external income or profit. They are stored as `type: 'transfer'`. A household-to-member allowance reduces household cash and increases the recipient's personal balance. It does not increase consolidated net worth for that household. Across separate households, each household's own net worth changes in the expected direction; a wider family scope can eliminate the transfer when both households are included.

Character-to-character one-off payments from the Character Economy tab route through RecurringPayments. Character transaction history merges the unified transfer ledger with legacy external income/expense records. Household transfer history is exposed through HouseholdEconomy and displayed in the Household Economy tab.

### Processing date contract

The current simulation clock exposes a year, not a complete month/day. HouseholdEconomy therefore invokes the processor through the explicit year-end checkpoint (`YYYY-12-31`) before annual household budgets are calculated. A simulation controller with a more precise date should call `processDuePayments(asOfDate)` with that exact ISO date whenever the date advances. Do not infer a month/day from a year-only value. `nextDueDate` is the first unpaid occurrence. The current data model does not retain historical daily/monthly cash balances, so overdue occurrences are processed sequentially against the payer's balance at processing time. When historical balances are unknown, set `nextDueDate` to the first occurrence that can be verified rather than backfilling an assumed payment history.

## EmploymentHistory

Source: `employment-history.js`; embedded records are written through CharacterCommands.

Each character may have multiple employment records in `character.employmentHistory`. A record contains an ID, optional employer ID/name, optional `workLocationId`, role ID/name, start and optional end date, employment type, optional salary, currency, pay frequency, optional hours per week, status and notes. Self-employment uses `employmentType: self_employed`, has no employer ID/name, and requires a `workLocationId` so the work can be allocated to the correct settlement. This is a dated employment record, not a separate character-level boolean; multiple jobs and changes of employment type remain representable.

Supported employment types: `unspecified`, `full_time`, `part_time`, `casual`, `seasonal`, `contract`, `self_employed`, `internship`, `apprenticeship`. Self-employed records must not declare an employer and must declare a work location. Other employment types still require an employer ID or name. Pay frequency may be omitted only while salary is unknown; when salary is supplied, both `paymentFrequency` and `currency` are required. Supported pay frequencies: `hourly`, `weekly`, `monthly`, `annual`. Hourly records require `hoursPerWeek`. Salary may be null when unknown. Dates are inclusive ISO dates; null end date means the job is open. Ended records remain in history. A return to a previous employer is a new record with a new ID, so concurrent jobs and multiple employment periods are preserved.

Character Manager → Skills → Employment provides the manual entry surface for dated employment records. It supports adding employment, ending an active record, and removing a record. Self-employment requires a work location and does not ask for an employer. Other manually entered employment records require an employer name. Domain-managed appointments (such as enterprise workers, teachers and government positions) should continue to be maintained in their owning manager rather than duplicated here.

CharacterCommands APIs: `getEmploymentHistory(characterId)`, `addEmploymentRecord(characterId, record)`, `updateEmploymentRecord(characterId, employmentId, updates)`, `endEmploymentRecord(characterId, employmentId, endDate, notes)`, `removeEmploymentRecord(characterId, employmentId)`, and `replaceEmploymentHistory(characterId, records)`.

EmploymentHistory APIs: `getHistory`, `add`, `update`, `end`, `remove`, `calculateAnnualIncome(characterId, year, options)`, `calculateHouseholdAnnualIncome(householdId, year, options)`, and `validateIntegrity()`. Annual-income result entries retain `employmentType`, employer details and `workLocationId`.

Annual salary is annualized from pay frequency and prorated by active days in the requested year. Hourly salary uses salary × hoursPerWeek × 52; weekly uses salary × 52; monthly uses salary × 12; annual uses the stored salary. Multiple concurrent records are added. Foreign-currency salaries are returned as excluded values; no exchange rate is invented. For self-employment, the salary field represents the character's recorded income/earnings for that activity, not an employee wage or payroll expense.

Profession definitions remain separate. Existing `profession.baseSalary` and `profession.customSalary` values are preserved as legacy data, but HouseholdEconomy no longer treats them as permanent annual salary streams. Dated employment income is reported separately from household-owned operating income and is not credited to household cash unless an explicit transfer is recorded. No automatic employment records are generated from profession entries because their employer, end date, pay frequency and actual employment period may not be known.

## Manual JSON editing and migration

Export a full backup and work on a copy. Use a strict JSON parser after edits. IDs must be unique and references must resolve.

- `recurringPayments` and `financialTransfers` are top-level arrays inside `data`.
- A schedule's `nextDueDate` must be on or after `startDate` and no later than `endDate`.
- A paid transfer record is evidence of an actual occurrence. Do not add a paid ledger entry without reconciling both balances.
- An occurrence key must be unique. For a recurring occurrence use `scheduleId|YYYY-MM-DD`.
- Employment records are embedded in each character's `employmentHistory` array. Use unique IDs, valid ISO dates, supported employment type/frequency and a three-letter currency.
- Do not invent historical employers, salaries, dates, account balances or payment occurrences. Leave salary null when unknown.
- Keep old profession salary fields in place until any separately reviewed migration is ready. Do not bulk-convert them without source evidence.

After manual editing, run `WealthSystem.validateIntegrity()`, `RecurringPayments.validateIntegrity()` and `EmploymentHistory.validateIntegrity()`. Then inspect household and character financial histories, compare payer/recipient balances, and verify that each occurrence key appears only once. Never repair a transfer mismatch by editing only the ledger or only one party's balance.


## Script load order

`employment-history.js` must load after CharacterCommands and HouseholdQueries and before HouseholdEconomy, because annual household income calls it. `recurring-payments.js` must load after CrossDomainTransaction and after the character/household state modules are available before any annual economy processing or one-off transfer UI is used. These services are loaded in Character Manager, Household Manager, Education Manager, Events Manager, Matchmaker and Settlement Manager. The legacy `no touch/RankManager.html` page does not load the cross-domain finance stack and is not a supported transfer-processing entry point.


## Management UI

`economy-management-ui.js` provides the shared modal surfaces used by Character Manager and Household Manager.

- `EconomyManagementUI.openRecurringPaymentsManager({ partyType, partyId })` manages recurring schedules and the financial transfer ledger for one character or household. It supports character/household payer and recipient endpoints, optional character bank accounts, amount/currency, weekly/monthly/annual frequency, start/end/next-due dates, pause/resume/complete, and editing.
- `EconomyManagementUI.openEmploymentManager(characterId)` manages a character's dated employment records: add, edit, and delete, including employer, role, start/end dates, employment type, optional salary, currency, pay frequency, weekly hours, and notes.

The UI calls the canonical `RecurringPayments` and `EmploymentHistory` services. It does not write directly to `masterData`. A blank salary remains unknown; the UI does not migrate profession data into employment records. A blank bank-account selection uses the party's cash/household balance. Transfers remain balance movements and are not classified as income, profit, or expenses.

The shared styles are in `css/economy-management.css` and use theme tokens with single-column forms and stacked rows on narrow screens. Character Manager loads `employment-history.js` and the shared UI after the recurring-payment service. Household Manager loads the shared UI after the recurring-payment service.


### Self-employment in Settlement

Settlement employment queries count active self-employed characters when their employment record's `workLocationId` is inside the settlement's location hierarchy. An Enterprise is not required. A character is counted once per settlement even if they have multiple active self-employment records there, and an existing enterprise worker takes precedence to prevent duplicate person headcounts.

Self-employed people contribute to the private-employment count and total employed headcount. Their recorded earnings are not added to employee `totalWages`; average employee wage uses the wage-earning employee count rather than the combined employed headcount. A future labour-income measure may report self-employed earnings separately. The current Settlement integration does not yet aggregate the other non-enterprise employment sources listed in the employment audit.


## Currency contract and legacy data

`G` is the only supported currency. Currency inputs are fixed/read-only in the Character and recurring-payment UI, and the shared formatter renders `G` without locale-specific currency symbols. Storage schema v7 migrates persisted currency-bearing records to `G`, preserving the numeric amount exactly and retaining the previous code in `legacyCurrency`. The normalizer applies the same rule to legacy envelope-less data and imported records. This is a denomination relabel, not an exchange-rate conversion. Never infer or apply an exchange rate during import, migration or reporting.
