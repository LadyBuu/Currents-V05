# Settlement Manager: user and calculation guide

This guide explains what a Settlement represents, how the Manager creates and edits one, what each tab reads or changes, and how the main calculated values are produced. It describes the current implementation in Currents-V05, not an aspirational simulation design.

For implementation ownership, dependencies, load order, and API contracts, see [the subsystem reference](modules/settlement/settlement-docs.txt) and [the maintenance README](modules/settlement/README.md).

## 1. What a Settlement represents

A Settlement is the civic and treasury record attached to a Location. It is not a second Location record and it does not own the people, businesses, homes, schools, religious organisations, or crime incidents inside that place.

The other domains remain authoritative:

- Location owns the place, its parent/child hierarchy, type, leaders, and leadership history.
- Character owns people, their professions, skills, and resolved current locations.
- Industry owns enterprises, their workers, ownership, and finances.
- Residence owns homes, units, occupancy, and property ownership.
- Education owns institutions, students, teachers, and qualifications.
- Religion owns religions, followers, and places of worship.
- Crime and Disaster own incidents and disaster records.

Settlement queries combine these records into a view of the selected Location and its geographic subtree. A displayed settlement total is therefore often a subtree total, not a count for the selected Location alone.

## 2. How settlements are created and selected

Settlement records are stored at `masterData.data.settlementData[locationId]`. The Location ID is the key and must match the record's `locationId` field.

Creation is automatic. At startup and after relevant Location changes, the Manager runs `SettlementFactory.ensureAllSettlements()`. It creates a record for an active, most-specific eligible Location:

- Location type priority 2–5 can host a Settlement.
- Priority 1 (country) cannot.
- A parent is skipped while it has a non-deprecated descendant at a more local priority.
- Existing records are preserved; the automatic process does not delete old records just because the hierarchy later changes.

The result is one automatically generated Settlement at the deepest eligible point in each branch. Legacy saves may contain older overlapping records. Those records are retained, so their subtree totals can overlap.

Use the shared Location tree in the Settlement sidebar to select a place. A place without a Settlement record is not a blank settlement waiting for manual creation: it is usually ineligible because a more specific descendant is the proper settlement host.

**Important:** settlement rank and Location type priority are separate systems. Location priority decides where a Settlement record may exist. Settlement rank (Hamlet through Metropolis) describes the Settlement's population/status tier.

## 3. What each tab is for

### Overview
The summary combines current rank, population, prosperity, wealth/debt, and key settlement indicators. Its actions include rank upgrade, feature management, specialization, budget, employment, and state-enterprise views.

- **Upgrade:** attempts the next rank only. The upgrade requires the next rank's minimum population and prosperity of at least 50. It does not automatically change rank just because population crosses a threshold.
- **Manage Features:** build, remove/refund, or demolish features.
- **Specialization:** assign or clear a role-based settlement specialization.
- **Budget / Employment / State Enterprises:** inspect the corresponding calculated summaries. The Budget modal is read-only.

### Economy
The Economy tab contains fiscal rates, budget/spending, justice, debt, financial reporting, and efficiency.

- **Tax Rates:** set the general tax rate, trade tariff, and industry tax rate.
- **Spending:** inspect the current military, infrastructure, and education spending values. The Spending modal is read-only; these values are set by the annual budget flow. They are not the same thing as the four budget-allocation fields.
- **Justice:** set justice severity and manage the watch (whether it exists and its size).
- **Debt:** borrow or repay treasury debt.
- **Financial Report:** inspect the current income, expense, and surplus calculation.
- **Efficiency:** inspect the derived efficiency score and its inputs.
- **Employment:** inspect settlement-subtree employment and state wage estimates.

Current fiscal validation ranges are inclusive: general tax 0–50%, trade tariff 0–30%, and industry tax 0–30%. Values outside those bounds are rejected, not silently clamped.

### Features
Build public settlement infrastructure from the feature catalogue. Each feature has a one-time construction cost, annual maintenance, and explicit effects such as prosperity, crime reduction, defence, trade, education, and literacy. The catalogue is authoritative; do not infer an effect from the feature's name.

A feature can be built if it is valid and not already present. The current rules allow financing: when treasury wealth cannot cover the full cost, the uncovered amount is added to settlement debt. The purchase still fails for invalid/duplicate features or unmet declared prerequisites. The current feature definitions do not declare prerequisites, so there are no catalogue prerequisites to satisfy at present.

Removing a feature refunds its listed construction cost. Demolishing is a separate action and records demolition history; it should not be treated as an interchangeable label for a refund.

Schools have an integration rule: creating an Education institution ensures the location's Settlement record (if eligible) and builds the single canonical `school` infrastructure feature if absent. Multiple institutions at one Location share that feature and do not each charge its construction cost.

### Roles
Role and apprenticeship information is aggregated from people whose resolved current Location is within the selected Settlement's subtree. It is not a second role-assignment database owned by Settlement. Role definitions, character professions, skills, and apprenticeship records remain owned by their respective domains.

Specialization is a separate Settlement setting. Choose a role in the Overview's Specialization action. It changes the Settlement's specialization field and contributes the role's configured prosperity bonus; it does not assign that profession to residents.

### Industry
Enterprise information is read from Industry. Settlement calculations use enterprise summaries from the selected Location and its descendants. Private enterprise profit can be taxed through the industry tax rate; state-owned and public/settlement-owned enterprise profit is handled in separate income categories.

Do not edit enterprise ownership or profit from Settlement. Use Industry Manager.

### Residence
Residence records, units, occupancy, and ownership are owned by Residence. The Settlement Residence tab is a location-scoped view and entry point for adding, viewing, editing, demolishing, or deleting residences. It does not create a second copy of household or property data.

### Education
Schools and other education institutions are owned by Education. The tab displays institutions in the Settlement's geographic subtree and provides institution create, details, and edit actions. Student counts, literacy, and education levels are derived from Education and Character data, not manually entered as Settlement statistics.

The education level catalogue is ordered from Illiterate, Basic, Literate, Educated, to Scholar. Higher order means a higher education level.

### Religion
This tab has two different concepts which must not be confused:

- **State religion** is the official religion recognised by the Settlement's government. Use the State Religion control and save recognition. It is an administrative choice, not a demographic calculation.
- **Dominant religion** is derived from the largest religious population group in the Settlement subtree. It is not automatically made the state religion.

The religious-law policy control determines whether religious laws are used as civil laws. Save the policy after changing it. The Settlement tab also lists active places of worship in the subtree and lets you create a place of worship for a selected religion. Religion records, followers, and worship places remain owned by Religion Manager.

A theocracy requires a valid, active state religion. The Settlement Religion tab lets you assign the state religion, but the settlement government-type assignment itself currently has no editor in Settlement Manager and is only exposed through `SettlementGovernmentCommands.setGovernmentType()`. A theocracy change is rejected unless a valid active state religion is already assigned. Removing the state religion while the Settlement is a theocracy is rejected.

### Crime
The crime rate shown here is a calculated settlement-level rate. It is not the number of crime incidents. Incident records are owned by Crime and are displayed through Crime queries. The current incident list is scoped to the selected Location itself; the vendetta list can aggregate households across the selected Location's subtree. These scopes are intentionally different.

Justice Settings opens the same justice/watch settings available from Economy.

### History
History displays settlement lifecycle and finance-related records, including annual debt processing, feature/demolition history, and other recorded events where available. It is not a complete replay of every external domain's history.

## 4. Configuration controls that are not currently exposed

The source has write commands for several settlement settings that do not yet have a normal editor:

- **Government type:** `SettlementGovernmentCommands.setGovernmentType()` exists, but Settlement Manager has no selector for assigning a type to the selected settlement. Data Manager's Government Types tab edits the available definitions, not the settlement's chosen type.
- **Budget allocation:** `SettlementFiscalCommands.setBudgetAllocation()` exists for the four allocation fields (`educationBudget`, `governmentSalaryBudget`, `infrastructureBudget`, `militaryBudget`), but there is no editor. The Budget modal is a calculated read-only summary. The Spending modal is also read-only and displays actual spending, which is set by the annual budget flow.
- **Direct rank override:** `SettlementRankCommands.setSettlementRank()` exists, while the UI exposes only the normal eligibility-based Upgrade action. Whether an administrator should be able to override rank directly is a product decision; it is not presented as a normal user setting at present.

Civil laws, state religion, religious-law policy, tax rates, justice severity and watch settings do have editor controls. Do not treat those as missing.

## 5. How the main calculations work

All values below are read-only derived results unless explicitly identified as stored inputs. The Manager does not continuously write calculated totals back into the settlement record.

### Population and geographic scope

Settlement population and most role, employment, education, religion, industry, and prosperity aggregates use the selected Location plus its descendants. Current-location membership is resolved through Location's semantic current-location resolver, which accounts for the explicit current location, movement history, and birthplace fallback. It is not safe to filter people only by a raw `currentLocationId` field.

Automatically created Settlement records do not overlap within a branch. Imported legacy records may overlap, so adding every Settlement's population together can double-count people. Use Location's population query at one intended scope for world totals.

### Rank eligibility and upgrade

The current rank is the stored `rankId`. Population determines which rank a Settlement qualifies for, but does not silently overwrite the current rank.

| Rank | Population band | Base tax | Prosperity multiplier |
|---|---:|---:|---:|
| Hamlet | 0–99 | 5 | 0.8 |
| Village | 100–999 | 15 | 0.9 |
| Town | 1,000–4,999 | 50 | 1.0 |
| City | 5,000–19,999 | 150 | 1.1 |
| Metropolis | 20,000–999,999 | 400 | 1.2 |

The current upgrade rule checks the **next** rank's minimum population and requires prosperity >= 50. It does not check the next rank's maximum population. A Settlement can only advance one tier per upgrade action. The rank's population multiplier is a separate definition used by systems that consume it; it is not a multiplier applied to the population count in the rank eligibility query.

### Tax, trade, and enterprise income

Let:

- `P` = population at the selected Settlement scope;
- `B` = current rank's baseTax;
- `T` = taxRate as a percentage;
- `R` = tradeTariff as a percentage;
- `I` = industryTaxRate as a percentage.

Then:

```text
populationFactor = max(1, P / 100)
taxIncome = floor(B × populationFactor × T / 100)
tradeIncome = floor(taxIncome × 0.3 × (1 + R / 100))
industryIncome = sum(floor(enterprise.annualProfit × I / 100))
```

Industry tax only includes enterprises with finite, positive annual profit across the Settlement subtree. State enterprise income is the sum of positive annual profits for enterprises with `ownerType === "state"`. Public enterprise income is the sum of positive annual profits for enterprises with `ownerType === "settlement"` or `ownershipType === "public"`.

```text
taxRevenue = taxIncome + tradeIncome + industryIncome
totalIncome = taxRevenue + stateEnterpriseIncome + publicEnterpriseIncome
```

The general tax rate therefore affects the base tax calculation and also affects trade income indirectly. The trade tariff changes the trade component only. The industry tax rate applies to positive enterprise profit; it is not a percentage of enterprise revenue or turnover.

### Expenses, surplus, and efficiency

```text
maintenance = sum(annual maintenance of built settlement features)
wages = stateEmployed × averageWage
spending = militarySpending + infrastructureSpending + educationSpending
totalExpenses = maintenance + wages + spending + governmentSalaryExpense
surplus = totalIncome - totalExpenses
```

Missing numeric spending values are treated as zero by the spending calculation. Missing government salary expense is also treated as zero. Missing required calculations such as employment or feature effects can make the complete total unavailable rather than fabricating a full result.

Efficiency is:

```text
efficiency = min(100, round((totalIncome / max(1, totalExpenses)) × 50))
```

The score is then classified using the finance definition bands: Excellent >= 80, Good >= 60, Average >= 40, Poor >= 20, otherwise Critical. It is a ratio-based score, not a direct percentage of income retained.

The debt ratio is:

```text
debtRatio = round(clamp(totalDebt / max(1, wealth + totalDebt) × 100, 0, 100))
```

When debt is zero, the ratio is zero.

### Debt and annual processing

The annual debt-interest rate is 5%. Interest is calculated as:

```text
interest = floor(totalDebt × 0.05)
```

The annual processor records `debtBefore`, `debtAfter`, `interest`, `wealthBefore`, and `wealthAfter` in `annualHistory`. It processes an explicit world year (or uses the current world year when omitted), but it does not advance the simulation clock itself.

Important limitation: annual settlement processing currently applies debt interest only. It does **not** automatically collect the calculated taxes, pay the calculated expenses, or add the calculated surplus to treasury wealth. Economy figures are a financial report, not yet an automatic annual cash-flow settlement.

### Crime rate

Crime rate is derived from a baseline of 0.05. The stored legacy `crimeRate` field, if present, is ignored. The calculation adds the following deltas:

| Input | Current effect |
|---|---|
| Base | 0.05 |
| Base prosperity < 30 | +0.10 |
| Base prosperity 30–49 | +0.05 |
| Base prosperity > 70 | -0.03 |
| Tax rate > 20% | +0.10 |
| Tax rate > 15% and <= 20% | +0.05 |
| Watch | `-min(0.30, watchSize / 100)`, only when enabled and size > 0 |
| Features | Negative of the feature catalogue's total crime reduction |
| Unemployment | `(unemployed / workingAgePopulation) × 0.10` |
| Military spending > 50 | -0.10 |
| Military spending > 20 and <= 50 | -0.05 |
| Religious unity > 80 | -0.02 |
| Religious unity < 30 | +0.03 |
| Active places of worship | `-min(0.03, count × 0.005)` |
| Disasters | Sum of recorded `crimeIncrease` values |

After adding the deltas, the result is multiplied by `1 - (justiceSeverity.crimeFactor × 0.3)`. The current factors are Lenient 0.3, Medium 0.5, Harsh 0.7, and Extreme 0.9. The final rate is clamped to 0.01–0.8. A harsher severity therefore reduces the calculated rate; it does not erase incident records.

The crime formula uses the stored `baseProsperity` input, not calculated prosperity. This avoids a circular dependency because prosperity itself uses the calculated crime rate.

### Prosperity

Prosperity starts at the definition's base value of 50. The query adds modifiers and clamps the result to 0–100 before rounding.

Current modifier rules include:

- Rank/population fit: -5 when population is below half the current rank's minimum; -2 when below its minimum; +2 when above 80% of its maximum.
- Built features: sum of their `prosperityBonus` values.
- Specialization: configured specialization bonus.
- Tax: -3 above 20%; -1 above 15%.
- Crime: -5 above 0.30; -2 above 0.20.
- Literacy: +2 above 70%; +1 above 50%.
- Employment: +3 above 80%; -3 below 40%.
- Negative treasury wealth: penalty up to -15, scaled by `min(1, abs(wealth) / 1000)`.
- Government leader: trait and tenure contribution from the current leader.
- Role diversity: +4 for more than 10 distinct roles; +2 for more than 5; -3 if there are no roles and no professions.
- Master concentration: +3 above 20 masters; +2 above 10; +1 when at least one exists.
- Specialization synergy: +2 when the specialization bonus exceeds 5 and there are more than 5 distinct roles.
- Underserved important roles: -3 when more than 3 of blacksmith, merchant, healer, farmer, carpenter, baker, and butcher are absent; -1 when more than 1 are absent.
- Average skill: +2 above 60; +1 above 40; -1 below 20 when professions exist.
- Religious unity: +3 at 80 or above; +1 at 60 or above; -5 at 20 or below; -3 at 30 or below.
- Active places of worship: up to +3, increasing by one per two places (rounded down).
- Dominant religion: +1 when a dominant religion exists.
- Public enterprise profit: +1 above 50; +3 above 100.
- Disasters: subtract the sum of recorded `prosperityLoss` values.

These are threshold effects, not smooth per-point scaling. For example, increasing literacy from 71% to 90% does not add more than the +2 literacy modifier. The detailed modifier breakdown is available from the prosperity query and should be used when explaining a particular result.

### Religious unity and dominant religion

Religious unity is calculated over the Settlement's Location subtree. The dominant proportion is the largest single group divided by total population; unaffiliated residents count as a group when comparing which group is largest.

```text
unity = 50 + (dominantProportion × 50)
         - min(10, unaffiliatedCount / 10)
         + (2 if dominantGroupCount > 10)
```

The result is clamped to 0–100 and rounded. If the subtree has no counted population or the Religion breakdown is unavailable, unity is unavailable (`null`), not an invented neutral 50.

A dominant religion exists only when the largest religion has a strictly greater count than the unaffiliated group. If unaffiliated residents tie or outnumber the largest religion, there is no dominant religion. State religion is independent of both calculations.

## 6. How to change common settings

These are the supported Manager workflows. Use the selected Settlement first, then the tab/action shown.

| What you want to change | Where to go | What to do |
|---|---|---|
| General tax, trade tariff, industry tax | Economy → Tax Rates | Edit the three percentage inputs and save. Respect the 0–50%, 0–30%, and 0–30% limits. |
| Military, infrastructure, education spending | Economy → Spending | Set the spending amounts and save. These amounts feed the expense and crime calculations. |
| Justice severity | Economy → Justice, or Crime → Justice Settings | Choose Lenient, Medium, Harsh, or Extreme and save. This changes the calculated crime-rate multiplier, not crime history. |
| Establish or resize the watch | Economy → Justice | Enable the watch and set a positive watch size. The crime reduction is capped at 0.30. |
| Borrow money | Economy → Debt | Choose Borrow, enter a positive amount, and confirm. Debt increases; this is not income from enterprises. |
| Repay debt | Economy → Debt | Choose Repay Debt, enter an amount up to the outstanding debt, or use Repay All Available where offered. |
| Build infrastructure | Features, or Overview → Manage Features | Choose a catalogue feature and Build. The cost is paid from wealth; any shortfall is financed into debt. |
| Remove/refund a feature | Features → Refund/Remove | Use the explicit remove/refund action. It refunds the listed construction cost. |
| Demolish a feature | Features → Demolish | Use the separate demolition action. Demolition history is recorded; do not assume it is identical to a refund. |
| Change specialization | Overview → Specialization | Select a role, or choose Clear Specialization. This does not assign the role to residents. |
| Upgrade rank | Overview → Upgrade | Review the displayed missing requirements. Upgrade when population reaches the next rank's minimum and prosperity is at least 50. |
| Assign official state religion | Religion → State Religion | Select a valid active religion and Save Recognition. This is separate from the demographic dominant religion. |
| Use religious laws as civil law | Religion → Religious-law policy | Enable or disable the policy and Save Law Policy. |
| Create a worship place | Religion → Create Place of Worship | Choose the religion and complete the Religion-owned place form. |
| Add an education institution | Education → New Institution | Create the institution through Education. The school infrastructure feature is reconciled automatically when the location has a Settlement. |
| Add/edit a residence | Residence → Add Residence / Edit | Use the Residence-owned form; occupancy and property data remain in Residence. |
| View jobs and wages | Economy → Employment, or Overview → Employment | Open the employment details. The values are derived from residents and employment records. |
| Inspect financial calculations | Economy → Financial Report / Efficiency | Review the income, expense, surplus, debt ratio, and efficiency breakdown. |

### Settings that are currently domain/API-managed

Some fields and command APIs exist without a corresponding editable control in the current Settlement Manager UI. Do not mistake the presence of a stored field for a visible form.

- Government type is validated and changed through `SettlementGovernmentCommands.setGovernmentType(locationId, type)`. The accepted types are none, monarchy, republic, theocracy, tribal, and feudal. Theocracy requires an active state religion. This command is not currently exposed as a general government-type selector in the Settlement tabs.
- Budget allocation fields (`educationBudget`, `governmentSalaryBudget`, `infrastructureBudget`, `militaryBudget`) are validated by `SettlementFiscalCommands.setBudgetAllocation`. The current Economy Budget modal is a financial summary; do not assume the allocation fields and actual spending fields are interchangeable.
- Civil law records are managed through `SettlementLawCommands.addCivilLaw`, `updateCivilLaw`, and related law commands. The Settlement tab currently exposes the religious-law policy, not a complete civil-law editor.
- Rank can be set directly through `SettlementRankCommands.setSettlementRank` for controlled administrative workflows, but the normal user-facing action is the validated one-tier Upgrade flow.

For these API-managed settings, use the relevant domain command rather than editing `masterData.data.settlementData` directly. Check the command's current signature and validation result before integrating a new UI.

## 7. Important distinctions and common surprises

- **Calculated income is not automatically collected.** The financial report estimates income; annual settlement processing currently applies debt interest only.
- **Budget allocation is not spending.** Allocation fields describe planned budgets. `educationSpending`, `infrastructureSpending`, and `militarySpending` are the current spending values used in expense and crime calculations.
- **Official religion is not dominant religion.** One is a government setting; the other is derived from population.
- **Settlement rank is not Location type.** A Town rank does not change the Location's hierarchy or type.
- **Feature construction may create debt.** A build can succeed even when wealth is insufficient because the shortfall is financed.
- **Removing and demolishing are distinct actions.** Follow the action label and resulting history/refund.
- **Crime rate is not crime count.** The rate is a derived index; incidents remain Crime-owned records.
- **Subtree aggregates can overlap in legacy saves.** Do not add all Settlement population totals together.
- **Missing data is not always zero.** Several complete calculations return unavailable when required inputs are missing. Check the detailed query result instead of treating a missing figure as a zero.

## 8. Safe editing and troubleshooting

Prefer the Manager and domain commands. Manual JSON edits bypass validation, coordinated cleanup, index rebuilds, and transaction rollback.

If a value looks wrong:

1. Confirm the selected Settlement is the intended Location in the hierarchy.
2. Check whether the displayed figure covers descendants.
3. Open the detailed report or query breakdown (especially prosperity, crime, and financial report) and identify the contributing modifier/input.
4. Check the owning domain: Industry for enterprise profit/ownership, Education for institutions and literacy, Religion for followers and worship places, Location for leaders and movement, Residence for homes, and Character for professions/skills.
5. Check whether the field is a stored input or a derived result. Changing a derived result directly will not fix its inputs.
6. If editing a save manually, back it up, preserve unknown fields, keep JSON types correct, and run integrity checks after import.

The annual processor's history is not a cash-flow ledger. It currently records annual debt interest and the before/after debt and wealth snapshots. Do not use it as evidence that taxes or expenses were actually transferred.

## 9. Source of truth

Implementation details and exact current definitions live in:

- `js/settlement/settlement-rank-definitions.js` and `settlement-rank-rules.js`
- `settlement-fiscal-definitions.js` and `settlement-fiscal-rules.js`
- `settlement-finance-definitions.js`
- `settlement-economy-queries.js`
- `settlement-crime-queries.js`
- `settlement-prosperity-queries.js`
- `settlement-religion-queries.js`
- `settlement-feature-definitions.js` and `settlement-feature-queries.js`
- `settlement-annual-processor.js`
- The corresponding `settlement-*-commands.js` files for validated changes.

If a number or behaviour changes in code, update this guide in the same change. The implementation is authoritative; this document exists to make its behaviour understandable, not to override it.
