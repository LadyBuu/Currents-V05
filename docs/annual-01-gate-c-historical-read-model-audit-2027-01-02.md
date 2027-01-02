# ANNUAL-01 Gate C — Historical Read-Model Closeout Audit

**Date:** 2027-01-02  
**Status:** Implementation closeout recorded; explicitly deferred policy and provenance dependencies remain.  
**Scope:** Historical read models, selected-year consumers and safe reconciliation. This audit does not authorise new financial, tax, treasury, ownership or employment policy.

## Executive result

Gate C's safe, independently implementable read-model work is merged. Historical queries fail closed when source facts are missing, malformed or inconsistent. The repository does not treat today's mutable values as evidence of past state.

Merged work includes:
- **#345:** Timeline selected-year integrity and historical controls.
- **#346:** settlement-interest retry correction-awareness; stale retries reject changed prior-year snapshots rather than silently no-op.
- **#347:** historical death dates respected during enterprise annual employment processing.
- **#349–#352:** family/Timeline rank corrections, dated rank-definition history, personal bank history and Timeline place-year controls.
- **#355:** production selected-year reconciliation verified. The coordinator has one real stage, `character-life-state`, with selected-year projection, deleted-record exclusion and persistence-failure rollback tests.
- **#356:** personal cash, debt and bank history. Explicit verified opening baselines are required; untracked mutations invalidate the relevant historical result. WealthSystem consumes known snapshots.
- **#357:** dated enterprise owner, ownership-type, shareholder and valuation history. New records receive explicit baselines; direct changes are recorded; broken or incomplete legacy histories remain unknown. WealthSystem consumes verified projections.
- **#358:** education progression outcomes capture versioned source-input snapshots. This improves auditability but does not make cumulative learning replay-safe.
- **#365 (design follow-on):** documents the source-keyed Education progression replay proposal, including chronological downstream rebuild, atomic rollback, legacy fail-closed rules and Character/Role owner handoffs. This is a design document only; historical progression remains disabled.
- **#360 (consumer follow-on):** the historical Character Family view now reports surrogacy-child relationships as unavailable when effective-year history is absent. It no longer projects the current surrogacy list into an earlier snapshot; current-year display remains supported.
- **#364 (consumer follow-on):** friendship and romance statistics now derive from the same selected-year projections as their active/former lists. Historical statistics no longer rely on current-state friendship counts, active committed partners or affair flags.

PR #355's integration checks passed. PRs #356, #357 and #358 each passed their Node and Chromium/browser-storage checks before squash merge. The #357 exact-head run passed both suites.

## Verified source and consumer contracts

### Personal finance

Character Economy supports explicit cash and debt opening baselines, dated cash transactions/transfers and dated debt balance snapshots. Bank accounts use dated opening balances and transaction histories. Character Manager routes supported updates through canonical commands. WealthSystem uses these snapshots for historical net worth.

No legacy balance is inferred from the current balance. Missing baselines, undated events, untracked edits or reconciliation mismatches leave the source unknown. Debt history records dated balances, not invented borrowing/repayment causes.

### Enterprise ownership and equity

New enterprises receive dated owner and ownership-type baselines, including explicit unowned state, and a share-register baseline at founding. Supported owner, ownership-type and share changes append dated history. Dated valuation queries preserve current value when a valuation is entered for an earlier year.

Historical queries validate event chains and reconcile projected history with current canonical state. Historical net worth consumes owner, shareholding and valuation projections. Legacy enterprises without complete dated provenance remain unknown; current owner/share/value fields are never backfilled into the past.

### Household wealth and assets

Household cash/debt, personal cash/bank/debt, registered assets, residence ownership/valuation and enterprise equity have selected-year read models. WealthSystem records missing sources and returns an incomplete/null net-worth result when required inputs are unknown. It does not substitute current residence or enterprise values into earlier years.

Legacy records still need verified baselines where possible. Residence and asset ownership/value histories must continue to distinguish unknown from known zero or unowned states. Registries must not double-count household and member holdings.

### Family, ranks and Timeline

Family edge projections and derived kinship/orphan queries use dated intervals and selected-year life state. Dated rank definitions and Timeline place-year controls are merged. Follow-on consumer corrections include #360, which makes surrogacy-child links without effective-year history unavailable in historical family snapshots, and #364, which resolves friendship and romance statistics from selected-year projections. This does not prove that every screen or secondary consumer has stopped reading mutable current relationship flags. Timeline and related cousin-owned work remain outside this implementation pass.

### Selected-year reconciliation and education

Data Manager invokes YearReconciliation on selected-year changes. Its only production stage is `character-life-state`, which projects canonical alive/deceased state. It is not a full annual replay engine and does not replay mortality consequences, education, finance or settlement.

Education progression outcomes now retain a versioned input snapshot, including student academic/enrollment state, degree and curriculum inputs, institution policy, life state and pre-progression proficiencies. Progression remains non-replayable because cumulative learning mutations do not yet support source-keyed replacement and rollback across later years. No unsafe stage is registered.

## Deferred dependencies and ownership boundaries

These are not safe to solve by guessing:

1. **Government definitions and succession:** appointment intervals are dated, but department/position definitions, hierarchy, requirements and reorganisation history are not. Government Manager is cousin-owned. No changes were made to it.
2. **Broader institutional offices:** Education and Religion leadership projections exist, but other staffing/office categories need an inventory and dated appointment contracts. The relevant manager areas are cousin-owned; no changes were made to them.
3. **Tax, treasury and payroll funding:** tax bases, rates, exemptions, destinations and treasury debit rules are not specified. Government payroll credits must not be relabelled as treasury-funded payments without a real ledger and policy.
4. **Education replay:** input snapshots exist, but cumulative learning and later-year rollback are not source-keyed. Replaying annual progression remains unsafe.
5. **Legacy provenance:** old cash, debt, bank, enterprise, residence and asset records may lack verified baselines. Their historical values must remain unknown until a source can be verified.
6. **Consumer completeness:** the read models exist, but every remaining selected-year UI/secondary consumer still needs an audit for direct current-state reads. Cousin-owned Timeline/Government/manager modules are excluded from this pass.

These dependencies require either source data, explicit product policy, or work in cousin-owned modules. They are not defects that can be responsibly hidden by adding a fallback to current values.

## Explicit non-actions

- No historical balances or ownership were inferred from present-day values.
- No tax, treasury, payroll-funding, school-account or institutional-finance policy was invented.
- No incomplete annual stage was registered with YearReconciliation.
- No unsafe historical education replay was enabled.
- No cousin-owned Role Manager, Government, Settlement, Location, Religion, Timeline, Matchmaker, Diagnostics or Events Hub work was modified.

## Gate C closeout decision

**The safe implementation scope of Gate C is closed and merged.** The remaining items above are recorded as deferred dependencies, not silently marked as implemented. Historical output must continue to distinguish known from unknown and must not claim complete net worth, historical department definitions, unsupported office assignments or arbitrary annual replay where the source contract is incomplete.

Reopening Gate C for any deferred item requires the missing policy/provenance or the relevant module owner's handoff. This closeout is not a claim that every legacy record has complete historical data; it is a claim that the supported read models and consumers are implemented, tested and fail closed at the documented boundaries.
