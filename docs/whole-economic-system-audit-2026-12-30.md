# Whole Economic System Audit and Simplified Behaviour Model

**Date:** 2026-12-30  
**Repository:** `LadyBuu/Currents-V05`, branch `main`  
**Status:** Source audit and design recommendation. No economic behaviour has been changed by this audit.  
**Related:** [Cross-domain Economy and Money-Flow Audit](cross-domain-economy-money-flow-audit-2026-12-30.md), [Economic Values, Settlement Costs and Currency Audit](economic-values-settlement-currency-audit-2026-12-29.md), [Canonical Money-Flow and Annual Ledger Design](canonical-money-flow-and-annual-ledger-design-2026-12-30.md).

## 1. Purpose and scope

The target is a lightweight world-simulation economy, not a full accounting or macroeconomic simulator. It needs to answer a few practical questions consistently:

- Do enterprises make or lose money?
- Does that result stay with the enterprise, go to a private owner, or contribute to public funds?
- Do households receive income and pay recurring costs and taxes?
- Can a settlement afford its recurring public costs?
- Does the settlement's available wealth rise or fall over time?
- Can the user correct a year and recalculate it without duplicating money?

The audit covers the current Settlement, Industry, Household, Government, Education, recurring-transfer and annual-processing source paths. It distinguishes calculated projections from mutations of stored wealth.

## 2. Recommended simple model

Use three kinds of money owner:

1. **Enterprises** own enterprise cash/wealth. Annual revenue less operating expenses and payroll produces the enterprise's annual result.
2. **Households** own household wealth. Actual income and expenses change that balance. Household wealth must not be credited with enterprise profit unless a defined owner distribution is actually made.
3. **Settlements** own public treasury wealth. The settlement receives public-enterprise net contributions, collected private-enterprise taxes and collected resident/household taxes. It pays recurring public expenses and any other spending that is actually executed.

Government and public institutions can remain operational domains without requiring a sophisticated separate banking system. Where an existing balance is stored, its owner must be clear. A projection or budget allocation is not cash.

### Settlement treasury calculation

For a selected settlement and its defined geographic scope:

```
closing treasury wealth
  = opening treasury wealth
  + public enterprise net contributions
  + private enterprise taxes actually collected
  + resident/household taxes actually collected
  + other explicit public receipts
  - recurring public expenses actually charged
  - other public expenditure actually paid
```

Important qualifications:

- Public enterprise contribution is its **net operating result after its expenses and payroll**, not gross revenue. It must not also remain counted as enterprise cash if the model treats the contribution as transferred to the settlement.
- Private enterprise tax is calculated from the agreed taxable profit and the settlement's industry tax rate. The remaining profit stays with the enterprise unless a separate owner distribution is defined.
- Resident/household tax must have one clear tax base and one collection path. Do not add a population/rank-based tax estimate to a household tax collection total if they represent the same tax.
- Recurring public expenses must be actual annual costs, not budget allocations or estimated salary requirements. If the current data only contains an allocation, show it as planned spending until a payment/debit is made.
- A public enterprise loss should reduce its retained wealth. Whether the settlement covers that loss is a separate explicit subsidy, not an automatic hidden transfer.
- Descendant settlement balances must not be added to the parent settlement's own treasury. A consolidated geographic report may show them separately.

This is a simple annual cash-flow model. It does not need double-entry journals to be useful. It does need a clear distinction between forecast, due, collected, paid and closing balance.

## 3. Current system map and findings

### Settlement

Source paths include `settlement-economy-queries.js`, `settlement-annual-processor.js`, fiscal/debt/wealth commands, feature queries and commands, employment queries, finance definitions and the Settlement Economy tab.

- Settlement Economy queries calculate projected tax, trade and industry income, state/public enterprise income, maintenance, wages and spending. These queries are read-only.
- General tax is currently a rank base amount scaled by population and tax rate. It is not derived from individual household income or wealth.
- Trade income is currently derived from the calculated general-tax income using a fixed multiplier and tariff factor. It is not based on recorded trade activity.
- Private industry tax is calculated from positive annual profit of private enterprises only. State and public enterprise results are reported through their separate contribution categories.
- State and public enterprise income are calculated from positive annual enterprise profit and added to the settlement's projected income.
- **Enterprise income classification:** Settlement now applies mutually exclusive categories: state ownership takes precedence, public ownership is counted separately, and private industry tax applies only to private enterprises. The prior state/public overlap and public/state taxation through the private industry-tax path are covered by regression tests in PR #148.
- Maintenance is read from settlement feature effects. Wage costs are estimated from state-employed headcount multiplied by average wage. Military, infrastructure and education spending are read from stored spending fields. Government salary expense is a separate stored field.
- Budget allocations are planned values, not actual transfers or proof that the treasury has paid them.
- Settlement annual processing currently applies debt interest and records an annual history snapshot. It does not settle the Economy query's projected income and expenses into settlement wealth.
- The current annual interest rule is a fixed 5% rate in Settlement finance definitions.
- Settlement feature construction costs and annual maintenance are fixed catalogue values. These are universal defaults, not contextual costs.

**Conclusion:** the current Settlement Economy screen is primarily a forecast. It is not a treasury statement and its displayed surplus does not currently increase settlement wealth.

### Industry and enterprises

Source paths include `industry-economics.js`, `industry-queries.js`, `industry-commands.js` and `industry-processor.js`.

- Annual enterprise profit is calculated from income less operating expenses and total payroll. The `otherPayroll` amount is included in the corrected aggregate.
- Annual Industry processing applies the net result to the enterprise's own wealth and handles enterprise debt interest.
- Industry has world-wide and exact-location batch entry points. The location-scoped processor selects exact-location enterprises; it does not automatically traverse a settlement's descendant locations.
- Settlement queries aggregate enterprise summaries across the settlement subtree. The processing scope and reporting scope therefore differ.
- Enterprise ownership classification does not itself transfer profit to an owner or settlement.
- Private enterprise profit can be used as the basis for settlement industry tax. Public/state enterprise profit is currently treated as settlement income in the projection, but the annual settlement processor does not actually transfer that contribution.
- Enterprise wages are included in enterprise costs. Household wage credit and settlement payroll reporting are separate paths and need reconciliation.

**Conclusion:** enterprise operating results are relatively clear, but public remittance, private owner distributions and the relationship between enterprise cash and household wealth are not consistently modelled.

### Households and recurring transfers

Source paths include `household-economy.js`, household commands/queries, `economy/recurring-payments.js` and `economy/wealth-system.js`.

- Household annual processing calculates income and expenses, applies the net result to household wealth and records annual processing data.
- It processes recurring transfers through the selected year-end checkpoint.
- Household income can include employment and enterprise-related projections. This creates a risk of crediting income that has already been paid by a Government or enterprise command unless the inputs distinguish projected from received income.
- **Resolved in PR #147:** the annual orchestrator now forwards its explicit selected year to every household annual processing call. A Node regression test confirms all households receive the selected year; Node and Chromium CI passed.
- Recurring payments are actual scheduled transfers, not merely annual estimates. They need a stable occurrence identity so processing a checkpoint again cannot debit or credit the same occurrence twice.
- Household wealth's exact semantic boundary (liquid cash versus broader wealth) must be explicit. A cash-flow calculation should not silently be applied to a net-worth figure that includes non-cash assets.

**Conclusion:** household annual wealth mutation exists, but its income sources and recurring transfer boundaries need a single consistent rule. Only actual received income should increase liquid household wealth.

### Government

Source paths include `government-economy.js`, `government-commands.js`, Government assignment/queries and the annual orchestrator.

- Government salary calculations produce annual salary requirements. These are not payment records.
- `paySalaryForAssignment` is a one-time full annual salary credit to the character's household. Repeated calls can credit repeatedly; salary calculation history is not payment history.
- Government salary requirements and Settlement wage estimates are not a reconciled payroll total.
- Household tax collection exists as a distinct annual stage, but it needs to be reconciled with Settlement's general-tax projection. The tax must be assessed once and credited to the appropriate public treasury once.
- A Government hierarchy/authority receiving each tax and paying each salary needs a clear owner, but this can be represented with simple existing balance fields and transaction records. A universal account hierarchy is not required.

**Conclusion:** Government has salary calculations and payment/collection operations, but no complete, unified payroll and tax settlement model.

### Education

Source paths include `education-annual.js`, `education-commands.js`, Settlement education queries and the Education Finance tab.

- The Education Finance tab is a projection. It does not itself pay funding or collect tuition.
- Annual Education processing charges tuition, applies public funding and processes private-school profit through separate commands.
- Tuition is a household debit and institution receipt with annual history/deduplication protections.
- Public funding is funded from Settlement wealth and recorded by year. It must not also be treated as an unspent Settlement allocation.
- Private-school operating profit is processed separately. Its owner distribution policy must not be inferred from ownership alone.
- Existing flat operating-cost allowances are assumptions, not individual teacher wages. Teacher/headmaster payroll is not yet a complete cross-domain employer flow.
- Funding and operating cost constants should be reviewed for scale and configurable policy, but this is a secondary realism issue compared with correct source/destination accounting.

**Conclusion:** Education has some of the stronger transaction boundaries, especially tuition, but its forecasts, public funding and institution profit must be presented separately.

### Apprenticeships and character progression

- Apprenticeship annual processing advances skills and lifecycle state; it is not itself a monetary settlement.
- Character age is derived from birth year and world year. It must not be treated as an annual cash mutation or duplicated-age risk.
- Salary payments and employment income are economic effects, but they must be linked to the responsible employer and receiving household, with a payment-period identity.

### Annual processing

- The annual workflow processes a selected year and does not advance the world clock.
- It combines progression and finance stages that have different mutation semantics and persistence boundaries.
- Some operations are event-like state transitions, some are actual transfers, and some are recalculations. A single permanent year lock is too blunt.
- Removing the lock without transaction-level safeguards is also unsafe because some commands can apply a second salary or annual wealth mutation.
- Annual processing should not be responsible for recalculating every read-only projection. The clock should remain separate from the event/transaction runner.
- A stage should be rerunnable only if it is derived or has a safe replace/reversal/deduplication strategy. A committed transfer should not be silently replayed.

**Conclusion:** retain a small coordinator only for genuinely year-triggered consequences. Do not make it the owner of all economy calculations.

## 4. Money-flow rules to adopt

1. **One balance, one owner.** Enterprise, household and settlement wealth are distinct. Do not add them together as though they are one pool.
2. **Profit is not owner income.** Enterprise profit remains enterprise wealth until a distribution or remittance is explicitly recorded.
3. **Public enterprise contribution is net.** Deduct enterprise operating expenses and payroll before calculating the amount available to the settlement.
4. **Tax is collected once.** Separate tax estimate/assessment from actual collection. One tax liability cannot be collected by both Settlement and Government paths.
5. **Wages move once.** Employer expense and household receipt are two sides of one economic event. Do not credit a household again during its annual income calculation if payroll already paid it.
6. **Budgets are not payments.** Allocations and salary requirements are forecasts/authorisations until the relevant command executes a debit and destination credit.
7. **Recurring expenses have periods.** Annual settlement expenses must be annualised once. Do not subtract monthly/weekly values as though they were annual totals or multiply already-annual values again.
8. **No silent money creation.** A payment without a funding source must be reported as unpaid/unfunded or explicitly treated as an external inflow.
9. **Retry safety belongs to the operation.** Use a year/entity/type occurrence key or a replaceable annual snapshot. Do not rely on one global permanent year lock.
10. **Scope is explicit.** A settlement's own treasury is not the sum of all descendant treasuries. Enterprise inclusion must use the same selected geographic scope in reporting and processing.

## 5. Recommended minimum annual model

Avoid introducing the proposed full double-entry ledger as a prerequisite. Start with a simple annual settlement record per entity/year, with:

- opening balance;
- calculated annual result or assessed amount;
- actual receipts;
- actual expenses/payments;
- closing balance;
- status and source references;
- a stable year/entity/operation key.

For **enterprises**, annual processing calculates operating result and updates enterprise retained wealth once for the year. A correction to the same year should replace/reconcile that year's result, not add it again.

For **households**, use actual income receipts and recurring expense occurrences. If existing annual net-income calculation remains, explicitly exclude income already posted as a payment. A corrected year must recompute from a known opening balance or use a year-specific adjustment.

For **settlements**, calculate the year result from:
- net contribution from public enterprises in the selected scope;
- private enterprise tax actually collected;
- resident/household tax actually collected;
- other explicit receipts;
- actual recurring public expenses and other payments.

Then update settlement wealth once and record the components in annual history. Do not use gross enterprise income, tax estimates, budget allocations or unpaid salary requirements as cash.

For **annual coordination**, keep progression, payroll, tax collection, enterprise results, household flows, education finance and settlement close as named stages. Each stage reports whether it is derived, committed, skipped or failed. The coordinator passes one explicit year to every stage and resumes only operations with safe idempotency or correction semantics.

## 6. Confirmed issues to resolve before implementation

| Priority | Finding | Required treatment |
|---|---|---|
| P1 | Settlement income is a projection, not actual treasury movement | Define and implement a simple annual treasury close |
| P1 | State/public enterprise classification could overlap | **Resolved in PR #148:** state ownership takes precedence; public and private categories are exclusive and regression-tested |
| P1 | Settlement projected tax and Government household tax collection may represent overlapping liabilities | Choose one assessment/collection path and one destination |
| P1 | Household annual processing did not pass the orchestrator's selected year | **Resolved in PR #147:** explicit year is forwarded and regression-tested |
| P1 | Government active assignment checks ignored startYear and selected year | **Resolved in PR #151:** active-only and explicit-year assignment queries filter dated intervals; salary requirements use the same snapshot year |
| P1 | Household annual income may include projected salary already credited by payroll | Separate forecast income from received transactions |
| P1 | Government salary helper can credit the same annual salary more than once | Add payment-year/assignment idempotency or a correction workflow |
| P1 | Public enterprise net contribution is projected but not transferred into Settlement wealth | Define whether public enterprises remit all/part of surplus and post it once |
| P1 | Settlement annual processor applies interest only, not the displayed annual surplus/expenses | Implement treasury settlement only after the above sources are reconciled |
| P2 | Industry exact-location processing differs from Settlement subtree reporting | Align scope or explicitly enumerate descendants |
| P2 | Recurring transfer retries require per-occurrence deduplication | Verify and test schedule occurrence identity and backdated catch-up |
| P2 | Budget allocation, forecast, due and actual payment can be conflated in UI/reporting | Label separately |
| P2 | Education teacher/operating costs use fixed assumptions and payroll integration is incomplete | Make operating costs configurable; keep teacher wages separate |
| P2 | Settlement feature maintenance and economic coefficients are hardcoded | Centralise/configure where scenario variation is meaningful |
| P2 | Household wealth may mix liquid cash and non-cash assets | Document the balance semantics before changing formulas |

## 7. Recommended implementation order

1. Correct the data/semantic bugs that can misstate current outcomes: enterprise classification overlap, explicit year propagation, and salary/recurring-payment duplicate protection.
2. Decide the small set of economic policies: public enterprise remittance share, resident tax base and destination, private tax destination, and which recurring settlement expenses are actually paid.
3. Add a read-only reconciliation preview showing projected versus collected/paid values and the resulting settlement treasury change.
4. Implement a settlement annual close that applies only actual, non-duplicated receipts and expenses and records a per-year breakdown.
5. Reconcile household annual income with payroll and recurring payments so an already-paid wage is not credited twice.
6. Reduce the annual coordinator to explicit year-triggered stages with per-operation retry safety. Do not add a global double-entry ledger unless a demonstrated need appears.
7. Revisit configurable feature/education operating costs after the core cash-flow model is coherent.

## 8. Acceptance criteria

- The same money is never simultaneously counted as enterprise retained wealth and settlement treasury income.
- Public enterprise contributions use net results after operating expenses and payroll.
- Private enterprise tax is based on profit and is not confused with owner distributions.
- Resident tax is assessed and collected once.
- Household wages are credited once, and employer costs are counted once.
- Settlement closing wealth equals opening wealth plus actual receipts less actual payments, with interest and other adjustments shown separately.
- A forecast or budget allocation never silently changes a balance.
- Reprocessing a year cannot duplicate payments, taxes, recurring transfers or annual balance changes.
- Annual reports explain each total in plain language and identify unpaid/unfunded amounts.
- The system remains a small, understandable simulation model rather than a full accounting platform.
