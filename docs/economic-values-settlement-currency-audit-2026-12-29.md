# Economic Values, Settlement Costs and Currency Audit

**Audit date:** 2026-12-29  
**Repository:** `LadyBuu/Currents-V05`, branch `main`  
**Status:** G currency implementation complete and regression-verified; Industry unnamed payroll summary defect fixed with regression coverage; new Character employment records now use annual G salary values with legacy-frequency compatibility. Remaining salary sources and configurable-cost implementation remain open.  
**Policy decisions supplied by the user:**
- All salaries and wage amounts are annual values. The application does not expose a month-based simulation/payroll calendar, so salary fields must not silently mean hourly, weekly or monthly amounts.
- All currencies are standardised to the single currency code `G`. Currency conversion and mixed-currency simulation are out of scope unless explicitly reintroduced.
- Arbitrary hardcoded expense amounts are not acceptable as universal economic assumptions. Costs should be configurable or derived from explicit, scalable rules. Percentage-based costs are a candidate, not an instruction to convert every monetary amount mechanically.
- Preserve specialised salary calculations such as Government position formulas.

## Executive findings

The initial audit found a mixture of annual monetary amounts, payment-frequency-dependent salaries, currency-selectable records, fixed scenario prices and fixed operating-cost assumptions. Currency handling has since been standardised to G; salary-period semantics and configurable operating-cost assumptions remain open. Settlement contains a particularly visible concentration of hardcoded monetary values and economic coefficients.

This is an audit and remediation plan, not permission to replace every number with a percentage. A fixed amount entered by a user as a contract, transaction, price or scenario-specific asset value is legitimate data. A universal hardcoded operating expense presented as suitable for every era and settlement is not.

## Confirmed findings

### ECON-01 — Annual salary contract is not consistent

**Status:** Confirmed; implementation required.

- New Character employment records now store salary directly as an annual G amount; the Character Skills form labels the field G/year and no longer asks for payment frequency or hours per week. `EmploymentHistory` treats records without a legacy frequency as annual. Existing frequency-bearing records retain their historical hourly/weekly/monthly annualisation for compatibility, including the hourly `hoursPerWeek` requirement; the UI displays their annualised equivalent. A later migration can preserve the original pay terms as audit metadata, but must not reinterpret old values silently.
- Government salary calculations in `js/government/government-economy.js` produce annual G amounts from position tiers, prosperity, experience and overrides. Department and location salary-requirement summaries now explicitly return `currency: 'G'` and `salaryPeriod: 'annual'`.
- Industry documents its wage aggregate as annual payroll in `js/industry/industry-economics.js`.
- Household service wage metadata and role salary metadata are treated as annual G under the shared policy. Household service wages now contribute to Settlement payroll and the employer household's annual expenses, with job-level totals and person-level employment counts kept distinct. The flat per-staff household expense placeholder has been removed.

**Required direction:** Make salary/wage amounts annual everywhere. Remove frequency multiplication from generic salary calculations and stop requiring `paymentFrequency`/`hoursPerWeek` for new records. Audit editors, commands, schemas, tests, imports and legacy records before removing fields. Existing records must not be silently reinterpreted: determine a safe migration/compatibility policy for hourly, weekly and monthly legacy values. Government's specialised formula remains, with its output explicitly documented as annual.

### ECON-02 — Currency standardisation to G

**Status:** Implemented across active manager services, UI, validation and storage; regression-verified.

- Added `js/core/currency.js` as the shared G-only currency contract and formatter; loaded by the active manager pages that use the shared formatting layer.
- Character bank accounts and payments, recurring payments/transfers, employment salary records, enterprise valuations, wealth assets and household income calculations now default to or validate against G.
- Economy management no longer uses locale currency formatting or an editable currency code; it displays G.
- Storage schema v7 migrates v6 currency-bearing records to G while preserving numeric amounts unchanged. The previous code is retained in `legacyCurrency` on migrated records for auditability. The storage normalizer also canonicalises currency fields on legacy envelope-less data and imported records, so unknown old schema labels do not bypass the G contract. No exchange rate is invented or applied.
- Remaining verification includes a full source scan of every active manager and import/export path, other display surfaces, and tests/CI. Legacy currencies should not be treated as exchangeable units: the migration is a denomination relabel with preserved numbers, not a financial conversion.

**Completed:** The expanded source pass covered the active Character, Economy, Industry, Household, Education, Government, Settlement and Role money surfaces. Shared defaults, validation, read-only controls, formatting, import/normalisation and persisted currency fields now use G. Keep the v7 migration lossless and explicit when extending the schema.

### Currency implementation coverage added during the source pass

The currency audit expanded beyond the initial service files to include presentation and command surfaces:

- Character Manager → Economy: personal assets, bank accounts and one-time payment currency fields are fixed to G; personal cash, balances and asset values use the shared formatter.
- Economy Manager: recurring-payment and employment currency fields are read-only G; money display no longer uses locale-specific ISO currency formatting.
- Industry valuation modal and enterprise details: valuation currency is fixed to G, and the command rejects non-G values.
- Role Manager role creation, editing, list and detail views: base salary labels now identify G/year.
- Household Economy and household finance modals: money labels now display G.
- Education institution finance and tuition modals/commands: tuition, funding and finance labels use G.
- Government economy tabs, salary modals and command feedback: salary budgets and salary outputs use G.
- Settlement economy helpers, fiscal allocation/debt modals and feature confirmation prompts: monetary displays and labels use G.
- Storage schema v7 migrates existing account, transaction, recurring transfer, household asset, employment and enterprise valuation currency fields. The storage normalizer also handles missing/legacy codes in imported and envelope-less data. It preserves amounts and stores prior codes as `legacyCurrency`.

The shared utility is loaded after core formatting in the active manager pages that use monetary features. The canonical load-order reference is updated. UI currency controls are not meant to offer alternatives: G is shown read-only, while domain commands and storage normalization enforce the same rule. Node regression CI passed 332/332 tests on the follow-up Role display commit ([run 52627731471](https://github.com/LadyBuu/Currents-V05/actions/runs/52627731471)); Chromium browser-storage CI passed on the preceding implementation/test commit ([run 52627586871](https://github.com/LadyBuu/Currents-V05/actions/runs/52627586871)). The only changes between those verification points were additional G display labels and documentation.
### ECON-03 — Settlement feature prices and maintenance are fixed monetary assumptions

**Status:** Confirmed.

- `js/settlement/settlement-feature-definitions.js` hardcodes one-time `cost` and annual `maintenance` amounts for each feature. The file explicitly describes these as gold amounts.
- Examples include walls (500 build / 10 annual maintenance), fortifications (600 / 15), watchtowers (150 / 4), and further fixed amounts across the catalogue.
- These are universal catalogue defaults, not values calculated from settlement size, prosperity, era, materials or an editable economic profile.

**Required direction:** Decide whether feature definitions should hold configurable base-cost/maintenance coefficients and calculate actual G costs from settlement context, or whether each feature should expose user-editable scenario values. Maintenance is a recurring operating expense and should use a scalable, documented rule. Construction cost may remain a user-configured one-off price, but should not be mistaken for an annual expense. Existing saved feature records and compatibility with current definitions need migration planning.

### ECON-04 — Settlement income uses embedded economic coefficients

**Status:** Confirmed.

- `js/settlement/settlement-economy-queries.js` calculates tax income from rank base tax, a population factor based on `population / 100` with a minimum factor of 1, and a tax-rate percentage.
- Trade income applies a fixed `0.3` multiplier and tariff factor.
- Industry income applies settlement industry tax rate to positive enterprise annual profit.
- These are economic model assumptions. They are not all literal expenses, but they materially determine settlement finances and should not be hidden inline.

**Required direction:** Centralise coefficients and define their units, scope and configuration source. Determine which are universal mechanics, which should be editable global defaults, and which should vary by settlement type, development, era or user scenario. Do not convert a multiplier into a percentage merely for cosmetic consistency.

### ECON-05 — Education operating cost requires a scalable rule

**Status:** Confirmed by the existing employment backlog and education documentation: Education currently describes a flat operating-cost allowance of 15 per teacher. It is not a teacher salary.

**Required direction:** Remove the universal flat monetary assumption. Design configurable institution operating costs using a percentage of a defined base (such as annual revenue or an explicitly configured operating budget), or another scalable formula tied to institution size and context. Define behaviour when the base is absent or zero. Keep teacher payroll separate and only calculate it when an explicit annual salary exists. The exact source call site and all related education finance paths remain part of the next implementation pass.

### ECON-06 — Industry payroll and expense semantics need reconciliation

**Status:** Partially confirmed.

- `js/industry/industry-economics.js` defines worker wages as annual payroll and also accepts `otherPayroll`, which is added to total wages.
- The annual profit calculation subtracts `enterprise.expenses` and total wages from income.
- The wider Industry summary path omitted `otherPayroll` from `_calculateTotalWages`, even though `IndustryEconomics.calculateTotalWages` includes it. This made enterprise summaries and their `annualProfit` overstate profit whenever unnamed payroll existed. **Fixed:** `js/industry/industry-queries.js` now includes validated non-negative `otherPayroll` in `totalWages`, and regression tests cover both correct aggregation and invalid values.
- The current model does not establish whether every enterprise expense is entered as an annual amount or calculated from a configurable rate.

**Required direction:** Document and enforce annual units for income, expenses, payroll and profit. Reconcile summary calculations with `otherPayroll`. Classify enterprise expenses as user-entered annual costs, recurring contracts, or calculated operating costs; only the last category should be replaced by scalable formulas.

### ECON-07 — Recurring payments are dated transfers, not annual salary records

**Status:** Confirmed distinction; currency work required.

- `js/economy/recurring-payments.js` supports weekly, monthly and annual payment schedules with actual due dates. These are payment execution frequencies, not salary units.
- Currency is now fixed to G and validated by the shared currency contract.
- The file explicitly treats transfers as movement of existing balances, not income or profit.

**Required direction:** Preserve schedule frequency where it describes when a transfer occurs. Do not confuse it with the unit of a salary field. Standardise all payment/transfer currency validation and defaults to G, and audit account/party currency migration.

## Additional Settlement source findings from the expanded pass

### Feature costs are consumed directly without contextual calculation

- `js/settlement/settlement-feature-commands.js` charges the definition's `feature.cost` directly and uses it for refunds.
- `js/settlement/settlement-feature-queries.js` sums the definition's fixed `cost` and `maintenance` values directly.
- This confirms that the catalogue values are active economic inputs, not merely descriptive UI examples. A future configurable/scalable model must preserve saved feature ownership and define how historic costs and current maintenance are represented.

### Settlement fiscal and annual processing boundaries

- `js/settlement/settlement-fiscal-definitions.js` owns the tax-rate, trade-tariff and industry-tax-rate definitions/ranges. These are percentages/rates, not G amounts.
- `js/settlement/settlement-fiscal-rules.js` validates those rates and budget allocation amounts.
- `js/settlement/settlement-finance-definitions.js` centralises annual debt interest at a fixed fraction of 0.05 and a separate prosperity/financial score formula. The interest rate is already centralised, but remains a universal fixed model assumption.
- `js/settlement/settlement-annual-processor.js` currently applies annual debt interest only. Its documentation explicitly says income/expense settlement and budget expenditure are not currently processed by the annual pipeline. The existence of budget allocations and calculated spending views must not be mistaken for an annual disbursement system.
- `js/settlement/settlement-economy-queries.js` calculates tax, trade and industry income and aggregates maintenance, wages, spending and government salaries for expense views. These outputs are calculations, not proof that the annual processor debits every category.

### Crime and public-order financial assumptions

- `js/settlement/settlement-crime-queries.js` contains fixed crime-rate bounds and multiple thresholds/modifiers, including effects from prosperity, tax rates, watch size, unemployment, military spending, religious unity and justice severity.
- These are mostly non-monetary coefficients or thresholds, but the military-spending and tax-rate effects depend on monetary/rate inputs. They should be centralised, documented and checked for scale sensitivity. Do not convert crime-rate coefficients into currency or operating expenses.

### Education finance UI

- `js/tabs/education-finances-tab.js` reads institution `costPerStudent`, income, expenses and funding values and formats currency in the UI.
- The finance tab displays tuition with an annual label. The source models and commands still need a field-by-field unit audit to confirm that every stored income/expense is annual G.
- `js/education/education-commands.js` contains the active calculations: public-school funding uses institution-type-specific per-student amounts (2, 5, 8, 10, 12, 15, 20 or 25) multiplied by student count and a prosperity modifier; private-school annual expenses include 15 per teacher, 2 per student for maintenance, and an additional 1 per student for specialised schools. These are institutional operating/funding assumptions, not teacher wages. The funding amounts are transferred from settlement wealth and recorded by year. The private-school expense calculation feeds profit history. All values need explicit annual semantics and a configurable/scalable cost policy before changing the defaults.

## Settlement audit scope

Settlement requires a dedicated pass across all tabs and domain modules, not just the economy query. At minimum inspect:
- Feature catalogue, construction cost, annual maintenance, ownership and upgrade effects.
- Taxes, tariffs, industry taxation, state-enterprise income and trade assumptions.
- Budget allocations versus actual spending; government salary requirements; debt, interest and repayment.
- Education, infrastructure and military spending inputs and their source/calculation rules.
- Prosperity, population, rank and settlement-type modifiers that influence monetary outcomes.
- Crime, justice, watch and law costs or penalties where they affect finances.
- UI labels, modal defaults, validation, previews and summaries for hardcoded monetary amounts.
- Settlement creation/default data and imported/legacy settlement records.

The audit must distinguish user-entered amounts from hardcoded universal assumptions and from non-monetary coefficients.

## Classification rules for the audit

1. **Annual salary/payroll:** all salary and wage fields are annual G amounts.
2. **User-entered transaction or contract:** retain as an explicit G amount with dates and clear one-off/recurring semantics.
3. **One-off asset/construction price:** may remain an explicit configurable G amount; document whether it is a catalogue default or saved scenario value.
4. **Recurring operating expense:** should be configurable or derived from a defined scalable formula, potentially a percentage of revenue/budget or a size/context-based rate.
5. **Economic coefficient:** centralise, name and document units; expose configuration only where scenario variation is meaningful.
6. **Non-monetary constants:** do not change merely because they are numeric.
7. **Legacy currency/pay-period data:** migrate deliberately and report ambiguous records rather than silently changing their meaning.

## Implementation sequence

1. Finish repository-wide verification of currency fields, defaults, formatters, selectors, import/export paths and persisted data; shared G contract and v6-to-v7 migration are implemented.
2. Complete Settlement monetary-value and coefficient audit across all tabs and calculations.
3. Trace the Education teacher allowance and all school/institution operating expenses to their source calculations.
4. **Government source audit completed:** position salary calculations and overrides are annual G; department/location requirements are annual totals for currently filled assignments. The salary-budget UI labels totals G/year and states that requirements are not disbursements. Settlement employment summaries now include active Government appointments and their annual position salaries, resolving each appointment against its effective year and deduplicating person-level wage-earner counts across concurrent enterprise and household-service jobs. This is employment/payroll reporting, not payment execution. `GovernmentCommands.paySalaryForAssignment` remains a separate one-time credit of one full annual salary amount; assignment commands do not call it, it is not a recurring payroll scheduler or payment ledger, and repeated calls credit repeatedly. Government salary history is override/calculation history, not a record of payments. Continue the remaining source audit across other managers and decide whether Government needs an explicit recurring payroll/disbursement ledger.
5. **Partially implemented:** New Character employment records use annual G values without frequency fields; legacy frequency-bearing records remain readable and are annualised compatibly. Extend the same explicit annual contract to every other salary/expense source, then decide whether a storage migration is warranted for legacy employment records.
6. Implement configurable/scalable operating-cost rules, beginning with Education and Settlement feature maintenance.
7. **Completed:** Reconciled the Industry enterprise summary with the authoritative annual payroll calculation by including `otherPayroll`; added regression coverage. Government's annual salary outputs and one-time payment boundary are now documented and exposed explicitly in the API/UI. Continue the remaining source-level unit and summary audit across the other managers.
8. Update subsystem documentation and run full Node and Chromium CI.

## Completion standard

The audit is complete only when every monetary field has a documented unit and currency, every recurring cost has a defined period, every salary is annual, every supported currency is G, and no universal hardcoded operating expense remains without an explicit user-approved reason. Tests must cover migration, calculations, validation, UI display and cross-manager aggregation.
