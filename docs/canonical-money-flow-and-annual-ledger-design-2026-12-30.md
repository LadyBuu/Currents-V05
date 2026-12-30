# Canonical Money-Flow and Annual Ledger Design

**Date:** 2026-12-30  
**Status:** Design proposal; no implementation authorised or performed  
**Parent task:** ECON-FLOW-01 — Reconcile cross-domain money flows and annual settlement  
**Related audit:** [Cross-domain Economy and Money-Flow Audit](cross-domain-economy-money-flow-audit-2026-12-30.md)

## 1. Design goals and non-negotiable rules

The economy should behave as one coherent accounting system while preserving domain ownership. Industry owns enterprise operations; Households own household balances; Government owns public fiscal accounts; Education owns institution operating accounts; Settlements own settlement treasuries. A shared ledger records transfers between them without making one manager the owner of every balance.

1. Every balance has exactly one canonical owner and account identity.
2. Every committed movement is recorded once in a balanced journal: total debits equal total credits.
3. All current monetary values use canonical currency G. No implicit conversion or silent currency substitution is permitted.
4. A projection, estimate, budget allocation, salary requirement or profit calculation is not a payment.
5. A transfer changes balances only when its journal transaction is committed.
6. Retrying the same annual operation cannot create a second payment or collection.
7. Historical committed transactions are immutable. Corrections use linked reversal/adjustment transactions, never silent edits.
8. Domain managers retain responsibility for their business rules; the ledger provides common accounting, validation and auditability.
9. Annual processing uses one explicit world year and a deterministic, resumable close.
10. Reports distinguish forecast, assessed/due, committed, paid/collected, outstanding and closing balance.

## 2. Account model

### 2.1 Account identity

Each financial account has a stable ID and these conceptual fields:

- ownerType / ownerId: canonical entity that owns the balance (settlement, enterprise, household, government authority, school/institution, or another explicitly supported entity).
- accountType: operating, treasury, retained earnings, payroll payable, tax payable, tax revenue, education funding, tuition revenue, operating expense, debt principal, interest expense, or another controlled category.
- locationId: optional reporting location. This is metadata, not ownership.
- currency: G.
- balance: derived from opening balance plus committed journal entries, or maintained as a rebuildable cache.
- status: active, closed, or archived, with closure rules that prevent new postings to invalid accounts.

Account IDs must not be inferred from display names, location labels or owner names. Ownership changes must be explicit and historically traceable.

### 2.2 Account ownership boundaries

- Enterprise owns operating cash and retained earnings. Its owner reference does not mean the owner already possesses enterprise money.
- Household owns household cash/wealth accounts. Household members do not each own the same household balance.
- Government owns authority/treasury accounts and designated tax, payroll or public-service accounts. The exact ownership level follows the existing world hierarchy and must be decided before implementation.
- Education institutions own operating accounts only where the model supports institution-level balances. A public funding allocation is not institution cash until transferred.
- Settlement owns its treasury account. Geographic scope is not account ownership; descendant balances must not be added to treasury cash.
- Person may own a personal account only if the existing data model explicitly supports personal wealth. Employment income credited to a household must not also be credited to each member's personal account.

A reporting aggregate may sum balances for display, but must never become an additional account or duplicate ownership.

## 3. Journal and transaction contract

### 3.1 Journal transaction

A committed transaction contains a stable transaction ID, transaction type and domain/source, world ID and explicit financial year/period, effective date or year checkpoint, description and optional source-record reference, idempotency key, status and commit metadata, and one or more journal lines.

Each journal line contains an account ID, debit or credit direction, positive amount, currency and optional memo. A transaction may contain more than two lines when a tax or funding payment is split, but total debits must equal total credits in the same currency.

### 3.2 Lifecycle

1. **Proposed:** calculated by a domain processor; no balance changes.
2. **Validated:** accounts, ownership, period, amount, currency, permissions and balancing have passed validation.
3. **Committed:** journal lines are durable and balances reflect the transaction.
4. **Reversed / adjusted:** a new linked transaction corrects a committed transaction. The original remains visible.

A failed proposal remains uncommitted and must not affect balances. A transaction must not be marked committed before all required journal lines and balance updates are durable. If storage cannot atomically persist a whole journal transaction, use a durable transaction envelope with explicit pending/committed state and recovery; never expose a half-posted transfer as successful.

### 3.3 Idempotency

Every generated annual operation has a deterministic idempotency key derived from world, year, operation type, canonical source entity and, where needed, destination or assignment. Examples:

- world/year/enterprise-profit/enterpriseId
- world/year/government-payroll/assignmentId
- world/year/household-tax/householdId/taxType
- world/year/education-funding/schoolId
- world/year/settlement-maintenance/settlementId/expenseType

A uniqueness check must prevent a second committed transaction with the same key. Re-running a completed stage returns the prior result. A corrected calculation uses an explicit revision or reversal workflow, not a random new ID.

### 3.4 Transfer and external-flow balancing

Internal transfers debit the payer account and credit the recipient account. Revenue from outside the modeled economy and costs paid outside it use explicit system counterpart accounts (for example, external customer receipts or external supplier payments), rather than unexplained balance changes. Debt principal and interest are separate transaction types and accounts.

A transaction must never credit a destination without an equal debit/counter-entry. A negative amount is not a substitute for reversing direction.

## 4. Domain policies

The ledger does not decide policy by itself. Each domain supplies a validated proposal under explicit rules.

### 4.1 Industry and enterprise

- Record operating revenue and expenses under the enterprise account, including payroll and other operating costs.
- Calculate annual operating result once from the agreed Industry calculation.
- Positive profit initially remains in enterprise retained earnings unless an explicit distribution policy says otherwise. Do not silently credit the owner or Settlement with the same profit.
- Owner withdrawals/dividends are separate transfers from enterprise to the owner's canonical account and reduce enterprise cash/retained earnings.
- State/public enterprise remittance is an explicit transfer to the designated public treasury. Do not count full enterprise profit as Settlement cash while leaving it in enterprise wealth simultaneously.
- Losses reduce enterprise retained earnings/cash according to the agreed loss policy; they do not create an owner payment.
- Decide whether owner distributions are automatic, configurable percentages, capped withdrawals or user-directed. Recommended default: retain profits unless an explicit distribution/remittance rule exists.
- Run each enterprise exactly once in the annual close, including enterprises in descendant locations when the selected scope is a settlement subtree.

### 4.2 Tax assessment and collection

- Define one canonical assessment per tax type, liable entity and financial year.
- Separate assessment (amount due) from collection (cash transfer). Unpaid tax remains an outstanding liability/receivable, not treasury cash.
- Tax policy explicitly identifies tax base, rate, liable owner, exemptions, destination authority, collection date, arrears and write-off rules.
- Existing Settlement general-tax, trade/tariff-derived and industry-tax projections must be reconciled with Government household tax collection. They must not be added together or collected independently when they represent the same liability.
- If a tax is shared between Government and Settlement, assess it once and split the committed receipt across recipient accounts in one balanced journal transaction or linked idempotent transfers.
- Tax on enterprise profit is based on the agreed profit definition and is separate from distributing remaining profit.
- The current population/rank-based general-tax formula and household tax collection path require an explicit policy decision before either is declared authoritative. Neither formula is silently replaced by this design.

### 4.3 Government payroll

- A filled appointment and calculated annual salary are payroll requirements, not proof of payment.
- Each payable assignment produces at most one payment per defined pay period, funded by the responsible Government account and credited to the employee's canonical receiving account (currently often the household).
- Decide whether annual salary is paid as one annual amount or scheduled instalments. Periods and totals must be consistent across Government, Employment and Settlement reporting.
- Unpaid, honorary or vacant positions create no wage transaction.
- Multiple jobs produce separate employer-side costs and recipient credits, with person-level headcounts deduplicated only in reporting.
- A salary payment references the assignment and period; calculation history is not payment history.
- Household credit and employee personal income must not both be posted unless they are distinct accounts and the allocation rule explicitly requires both.

### 4.4 Household income and expenses

- Household annual processing consumes committed income and expense transactions or creates clearly identified external-flow transactions. It must not re-credit wages or distributions already posted by the payer.
- Member employment projections may be used for forecasts, but actual household wealth changes only through committed receipts/payments and explicitly defined non-cash adjustments.
- Recurring transfers use the same journal contract and idempotency rules as annual transfers.
- Pass the selected financial year explicitly through every household annual-processing call.
- Define whether household wealth is liquid cash, net worth or a mixed aggregate. Cash movements must not be applied directly to net worth without accounting for assets and liabilities.

### 4.5 Education funding, tuition and operating costs

- A Settlement education allocation is a budget authorisation/cap, not school income.
- Public funding is paid from the responsible public account to the institution account when the funding stage commits.
- Tuition is paid by the liable household (or its defined payer) to the school. Do not record tuition as school revenue without the matching payer debit or an explicit external funding source.
- Private-school operating profit remains with the school/business account unless a defined owner distribution occurs.
- Teacher/headmaster wages require explicit paid appointment terms and must be separate from flat operating-cost allowances.
- Record operating costs, payroll and funding as distinct categories so teacher wages are not counted twice.
- If a school has no independent account in the current data model, choose its canonical financial owner before implementation; do not invent a second balance store.

### 4.6 Settlement treasury and public expenditure

- Settlement owns one treasury account for its own funds. Descendant settlements' treasuries remain separate accounts.
- A settlement fiscal report may show a consolidated subtree view, but must label it consolidated and must not present the sum as the selected settlement's own cash.
- Budget allocations are planned/authorised amounts. Actual expenditure is a separate committed transfer to the supplier, employee, institution or service account.
- Taxes and enterprise remittances enter the treasury only when collected/transferred.
- Maintenance, infrastructure, military and other expenses are posted once against the responsible treasury and credited to the actual recipient or an explicit external supplier account.
- Debt principal, new borrowing, repayments and interest are distinct. Applying interest creates an auditable transaction and must not silently overwrite wealth/debt fields.
- A treasury deficit is allowed only if policy permits borrowing/overdraft; otherwise the annual close reports the unfunded amount and leaves the transaction uncommitted. Never create money to make a budget appear balanced.

## 5. Annual close workflow

### 5.1 One explicit year and scope

The annual close receives an explicit world ID, financial year and scope. Scope may be the whole world or a selected settlement subtree, but every participant uses the same scope contract. Resolve location ancestry once and reuse it; exact-location processors must not be mistaken for subtree processors.

### 5.2 Recommended deterministic stages

1. **Preflight:** validate world/year, scope, currency, account ownership, duplicate/overlapping settlement scopes, missing references and prior close status.
2. **Snapshot and preview:** calculate opening balances, assessments, payroll requirements, enterprise results, proposed funding, planned expenditure, debt interest and projected closing balances. No mutation.
3. **Approval:** user confirms the preview. Record the approved preview/version so changed source data requires a new preview.
4. **Commit operational results:** process enterprise operations and retained profit/loss; do not distribute automatically without policy.
5. **Commit payroll and recurring obligations:** Government, Education and other employer payroll; scheduled recurring transfers for the selected year.
6. **Commit tax assessments and collections:** assess once, collect according to policy, record arrears and distribute tax shares.
7. **Commit education finance:** tuition, public funding and school operating transactions, with clear payer and recipient.
8. **Commit settlement receipts and expenditure:** remittances, grants, maintenance and approved public expenditure.
9. **Commit debt service:** interest and principal repayments/borrowing as separately authorised operations.
10. **Reconcile and close:** verify balanced journals, idempotency, opening + net movements = closing, domain totals and no duplicate scope aggregation. Mark the year closed only when all required stages have truthful terminal results.

This order is a proposal. Dependencies may require a different sequence once tax bases, payroll periods and school-account ownership are decided. The final order must be explicit and tested, not incidental to UI call order.

### 5.3 Preview and result report

The preview shows, per domain and account: opening balance; forecast income/receipts; assessed/due amounts; proposed transfers in and out; planned versus authorised budget; actual committed receipts/payments; unpaid/arrears and unfunded expenses; debt principal and interest separately; projected closing balance; warnings, skipped work and unresolved policy/data issues.

After execution, the result report shows actual committed amounts, transaction references, failed/skipped stages, outstanding liabilities and final balances. It never labels a projection as collected or a requirement as paid.

### 5.4 Failure, retry and recovery

- Each stage records pending, running, completed, failed or skipped status with a durable checkpoint.
- Each transaction is atomic at journal level and idempotent across retries.
- A failure after some domains commit reports partial completion and allows safe resume from the first incomplete operation.
- Do not roll back unrelated already-committed transfers merely because a later domain failed; use compensating reversals where correction is required.
- The annual close is not complete while required stages remain failed or unresolved.
- Reopening a closed year requires an explicit correction/reversal process and an audit reason.

## 6. Reporting and reconciliation

Every finance surface distinguishes:

- **Forecast:** calculated estimate, no posting.
- **Assessed / due:** legally or operationally owed, not necessarily paid.
- **Committed:** recorded in the ledger.
- **Paid / collected:** committed cash transfer.
- **Outstanding:** due but unpaid.
- **Closing balance:** opening balance plus committed debits/credits and approved adjustments.

Every aggregate states whether it is own-account, direct-location or consolidated-subtree data. Enterprise profit, Settlement tax revenue, owner income and household wealth must not be summed as independent cash receipts when they represent successive stages of the same money.

A reconciliation report flags unbalanced or orphaned journal lines, duplicate idempotency keys, missing/closed accounts, mismatched year or currency, projections without a transaction policy, duplicate taxes/payroll/funding, balances inconsistent with journal movements, and overlapping geographic scopes.

## 7. Decisions required before implementation

1. Which Government level owns each treasury and receives each tax type?
2. Is the existing rank/population general-tax formula authoritative, or should tax be assessed against household income/wealth? How does it relate to the existing household tax stage?
3. What actual event/transaction base should replace or substantiate derived trade-income projections?
4. Should private owners receive automatic dividends, configurable withdrawals, or only user-directed distributions? What remittance rate applies to state/public enterprises?
5. Does household wealth mean liquid cash, net worth, or an aggregate including assets?
6. Are annual G salaries paid once per year or in instalments? Which receiving account is canonical?
7. Do schools own balances, or are their finances held by a parent Education/Government account? How are private schools represented?
8. Are public budget allocations caps, reservations, or planned amounts? Can expenditure exceed allocation, and who authorises it?
9. May a settlement or institution borrow automatically, or must an unfunded expense remain unpaid pending approval?
10. Can users close one settlement subtree independently, or must all domains close at world level to prevent cross-boundary transfers being processed twice?

## 8. Implementation sequence (after design approval)

1. Inventory all balance fields and existing transfer helpers; map each to canonical account ownership without changing behaviour.
2. Define account/journal types, validation and a read-only reconciliation view. Decide persistence and migration strategy.
3. Adapt existing transfer primitives to balanced, idempotent journal postings while preserving current workflows.
4. Resolve the policy decisions in section 7 and document defaults.
5. Migrate one low-risk flow end-to-end, then enterprise distributions/remittances, Government payroll/tax, Education, and Settlement treasury.
6. Integrate the annual close with preview, confirmation, durable checkpoints, retry/resume and reconciliation.
7. Add migration, regression, failure-injection and multi-year tests before enabling the workflow.

No implementation should begin until account ownership, tax authority, enterprise distribution policy, payroll cadence, school account ownership and annual-close scope are decided.

## 9. Acceptance criteria

- Account ownership is unique, stable and independent of geographic reporting scope.
- Every committed journal transaction balances to zero in G.
- Projections and allocations never mutate account balances.
- All existing transfer types have explicit payer, recipient, period and idempotency semantics.
- Repeated annual execution produces no duplicate transaction or balance movement.
- Enterprise retained earnings, owner distributions and public remittances reconcile.
- Taxes are assessed once and collection is distinct from assessment.
- Payroll requirements, disbursements and household receipts reconcile.
- Education funding, tuition, school operating costs and payroll reconcile.
- Settlement own-treasury and consolidated-subtree reports are clearly distinguished.
- Annual close can preview, confirm, resume safely after partial failure and report truthful outcomes.
- Reconciliation detects imbalance, duplication, orphaned accounts and opening/closing balance discrepancies.
- Node and browser tests cover each domain, retries, reversals, overlapping scopes, deficits and partial persistence failures.
