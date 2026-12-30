# Cross-domain Economy and Money-Flow Audit

**Date:** 2026-12-30  
**Status:** Source-level audit complete; implementation work not yet started  
**Scope:** Settlement, Industry, Household, Government, Education, recurring transfers and annual processing.

This audit distinguishes three things that the current interfaces sometimes present as though they were interchangeable:

1. **Projection/reporting:** a query estimates income, expenses, profit or a budget requirement.
2. **Accrual/annual processing:** a domain updates its own balance or records a yearly result.
3. **Transfer/payment:** money is actually debited from one owner and credited to another.

A calculated figure is not proof that money moved.

## Executive finding

The economy is not currently one connected treasury. It is a collection of domain-owned financial models with uneven annual processing and only partial transfer integration.

The Settlement Economy tab is a read-only financial projection. Industry annual processing updates enterprise wealth/debt. Household annual processing updates household wealth using household income and expenses. Government and Education expose some salary, tax and school-finance processing. These systems do not yet reconcile through one authoritative, auditable set of transactions.

Consequently, a profitable enterprise can coexist with an indebted household or settlement, and a settlement can report projected income without that amount ever being credited to its treasury. Some of this separation is intentional ownership modelling; the missing, inconsistent transfers and annual orchestration are the actual gaps.

## Findings by domain

### 1. Settlement treasury and fiscal report

**Sources:** `js/settlement/settlement-economy-queries.js`, `js/settlement/settlement-annual-processor.js`, `js/settlement/settlement-fiscal-commands.js`, `js/settlement/settlement-fiscal-rules.js`, `js/tabs/settlement-economy-tab.js`.

- Settlement income is calculated from general tax, derived trade income, industry tax on positive private enterprise profit, full positive state-enterprise profit, and full positive public/settlement-enterprise profit.
- Industry tax is a percentage of **annual profit**, not revenue/turnover.
- The general tax calculation is rank base tax scaled by population and tax rate. It is not currently calculated from each household's actual income or wealth.
- Trade income is derived from the calculated tax income and tariff. It is not an independent trade ledger or a sum of recorded trade transactions.
- Settlement expenses are calculated from feature maintenance, estimated state wages, stored military/infrastructure/education spending and government salary expense.
- Wage expenses use Settlement employment's state-employed count multiplied by its average wage. This is an estimate, and employment/payroll aggregation is still incomplete across Government and Education appointments.
- Budget allocations are stored target amounts. They are not reservations of cash, actual spending, or proof that the treasury has enough money.
- The financial report, surplus, efficiency and budget summary are read-only queries. They do not change wealth.
- The Settlement annual processor currently applies 5% debt interest, reducing settlement wealth and increasing debt. It does not collect the report's calculated taxes, pay the report's expenses, or apply the calculated surplus to treasury wealth.

**Confirmed gap:** Settlement fiscal projections are not settled into the Settlement treasury. A positive report surplus does not currently mean the treasury balance increases.

**Scope warning:** most Settlement aggregates include the selected location and its descendants. Imported legacy Settlement records can overlap, so totals across those records may double-count the same geographic subtree.

### 2. Industry and enterprise finances

**Sources:** `js/industry/industry-economics.js`, `js/industry/industry-processor.js`, Industry commands and queries, `tests/industry-annual-finance.test.js`.

- Enterprise annual profit is calculated as income minus operating expenses minus total payroll. It is not gross revenue.
- Annual processing applies accumulated net profit to the enterprise's own wealth and applies debt interest to its own debt. The enterprise is the balance owner.
- The processor has world-wide and exact-location batch entry points. The location-scoped processor only selects enterprises whose `locationId` exactly matches the supplied location; it does not automatically traverse the location subtree.
- Settlement reads enterprise summaries across its location subtree, which is a different scope from Industry's location-scoped batch processor.
- Private enterprise profits can contribute to Settlement only through the Settlement's industry tax calculation. State/public enterprise profits are included as separate Settlement income categories.
- The audited Industry annual transition does not itself distribute enterprise profit to a character owner, household owner or settlement owner. Owner identity and ownership classification do not, by themselves, create a cash transfer.
- Enterprise wages are included in enterprise costs/profit. Settlement employment consumes the Industry payroll aggregate, but the wider cross-domain payroll contract remains incomplete.

**Confirmed gap:** enterprise balance growth and owner/household income are separate. A profitable character-owned or household-owned enterprise does not automatically imply a corresponding credit to its owner's wealth. Any owner distribution, retained earnings policy, dividend or withdrawal needs an explicit rule and transaction.

**Scope warning:** a settlement-wide annual Industry run must enumerate its subtree or use a new subtree-aware processor; calling the existing exact-location batch once is insufficient.

### 3. Household finances and employment income

**Sources:** `js/households/household-economy.js`, Household queries/commands, recurring-payment integration, `docs/modules/households/README.md`.

- Household annual processing calculates household income and expenses, applies the net change to household wealth and records an annual economy transaction.
- It processes scheduled recurring transfers through the year-end checkpoint before calculating the household budget.
- Household income can include member employment income and enterprise-related income projections; expense calculations include relevant household costs and annualised household service wages.
- Household processing does not turn every enterprise profit into a household credit merely because the household owns that enterprise. The exact relationship between enterprise retained profit, owner distributions and household income needs an explicit consistent policy.
- Household annual catch-up is its own workflow and is not equivalent to a coordinated full-world annual settlement.
- The full annual orchestrator currently calls `processAnnualEconomy(household.id)` without forwarding its explicit `processYear` argument in the inspected call site. This should be verified/fixed so backdated or multi-year processing cannot silently use a different year source.
- Recurring transfers have their own schedule/occurrence processing. They are actual transfer machinery, but are not yet a universal ledger for every salary, tax, enterprise distribution and public expense.

**Confirmed gap:** household annual wealth processing exists, but household income projections, enterprise retained earnings and actual owner transfers need reconciliation to prevent either missing income or double-counting.

### 4. Government salaries and taxes

**Sources:** `js/government/government-economy.js`, Government commands, `js/events/annualProcessing.js`, Government economy UI and the employment audit in `docs/maintenance-backlog.md`.

- Government salary calculations are explicitly annual G requirements. A salary requirement is not the same thing as a payment.
- The inspected `paySalaryForAssignment` helper credits the character's household with one full annual salary as a one-time transfer. It is not itself a recurring payroll scheduler or payment ledger; repeated calls can credit repeatedly unless the caller guards them.
- Salary override/calculation history is not proof of payment history.
- The annual orchestrator contains stages for Government salary processing and household tax collection, with result counts and error reporting. These are distinct from the Settlement financial report's projected tax and wage totals.
- Household tax collection and Government salary processing must be traced to their canonical command implementations and transaction boundaries before treating the orchestrator's result as a complete fiscal ledger.
- Government positions are not yet included in Settlement employment/payroll aggregation, despite annual salary calculations and payment-related paths.

**Confirmed gap:** Government salary requirements, actual disbursements, Settlement wage estimates and household salary credits are not yet one reconciled payroll model. The same applies to tax projections versus actual tax collection.

### 5. Education finances

**Sources:** `js/tabs/education-finances-tab.js`, Education annual processing and `js/settlement/settlement-education-queries.js`.

- Education Finance tab explicitly describes itself as a projection, not a ledger. Tuition, public funding and private profit are calculated from current enrolment and current settings.
- The tab is read-only and does not apply funding or private-school profit.
- Education annual processing has separate finance operations for public-school funding and private-school profit.
- Settlement's education budget is a stored allocation/read, not proof that funds were transferred to an institution.
- The flat operating-cost allowance for teachers is not an individual teacher salary. Teacher/headmaster appointments still lack a general individual payroll contract.
- The Settlement employment/payroll aggregate does not yet include school teachers/headmasters as paid staff.

**Confirmed gap:** projected education funding, annual school finance mutations, Settlement education allocations and teacher payroll are not presented as one reconciled flow.

### 6. Annual processing and orchestration

**Source:** `js/events/annualProcessing.js`, Settlement and Industry annual processors, Household annual processing.

- `processFullAnnualUpdate` contains stages for character progression, salaries, tuition, education, apprenticeships, education finances, Government salaries, household tax collection and household annual economy.
- The inspected full annual orchestrator does not invoke Settlement annual processing or Industry annual processing.
- Settlement annual processing currently handles debt interest only.
- Industry annual processing is separately callable and owns enterprise balance/debt updates.
- Household catch-up can run independently. It is not a substitute for one coordinated world-year close.
- The annual orchestrator's call-site coverage still needs verification; a function existing in source does not prove that the user has a reliable, deliberate UI workflow for invoking it.
- Annual processing needs explicit year propagation, idempotency, transaction boundaries, ordering, failure reporting and a clear distinction between projections and completed transactions across every domain.

**Confirmed gap:** there is no single verified annual close that reconciles all enterprise, household, government, education and settlement financial effects for the same world year.

## Required design decisions before implementation

1. **Currency ownership:** Every balance has one canonical owner. Moving money requires a debit and matching credit, not a copied value.
2. **Enterprise profit policy:** Define retained earnings, owner withdrawals/dividends, state/public remittance, loss handling and whether distributions are automatic or user-directed.
3. **Tax policy:** Define who is taxed, the tax base, rate, collection destination, collection timing, exemptions, arrears and the relationship between Settlement tax projections and Government household tax collection. Avoid collecting the same tax twice.
4. **Payroll policy:** Define employer funding source, employee/household credit, annual period, unpaid appointments, multiple jobs, payment records and retry/idempotency behaviour.
5. **Public budgets:** Define whether allocations are caps, planned amounts or reserved funds; define when actual expenditure is debited and which institution/recipient is credited.
6. **Education finance:** Reconcile Settlement allocations, public-school funding, private-school profit, tuition and teacher payroll without counting the same transfer as both funding and income.
7. **Annual close:** Establish one explicit year-close sequence with preview, confirmation, per-domain results, durable transaction boundaries, idempotency and recovery from partial failure.
8. **Reporting:** Show projected, due, paid/collected, unpaid, transferred and closing-balance figures separately. Show source and destination for every actual transaction.

## Recommended implementation order

1. Build a read-only money-flow inventory and transaction ledger contract with canonical owner, source account, destination account, amount, currency, period, transaction type, idempotency key and status.
2. Reconcile existing transfer primitives and annual processors; fix explicit-year propagation and duplicate-payment risks.
3. Implement and test enterprise retained-profit and owner/public remittance policy.
4. Implement Government payroll and tax collection as auditable, idempotent transfers, then integrate them into Settlement reporting and employment aggregates.
5. Reconcile Education funding and operating expenses with Settlement budgets and school accounts.
6. Add Settlement treasury annual settlement for the remaining fiscal categories, ensuring taxes and enterprise profits are not duplicated.
7. Integrate every domain into a single explicit annual close and test multi-year runs, retries, partial failures and balance conservation.

## Acceptance criteria

- Every actual transfer has one debit and one equal credit, with the same currency and year/period.
- No projected amount changes a balance until its owning transaction is committed.
- Every annual transaction is idempotent for its owner, type and year.
- Retrying a failed or completed annual stage cannot duplicate salaries, taxes, distributions, funding or expenses.
- Enterprise profit, owner income, household wealth, Government receipts and Settlement treasury wealth reconcile without double-counting.
- Settlement reports distinguish projections from actual cash movements and opening from closing balances.
- A full annual close reports successful, skipped and failed work per domain and never claims success when a participant failed.
- Tests cover profitable and loss-making enterprises, private/state/public ownership, household owners, multiple jobs, unpaid appointments, tax collection, school funding, treasury deficits, debt interest, retries and partial persistence failures.
