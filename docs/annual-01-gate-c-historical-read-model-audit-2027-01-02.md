# ANNUAL-01 Gate C — Historical Read-Model Closeout Audit

**Date:** 2027-01-02  
**Status:** Implementation review complete; Gate C is not fully closable without additional dated source history.  
**Scope:** Historical read models and consumers only. This audit does not authorise new financial, tax, treasury, ownership or employment policy.

## Executive result

The repository has several reliable historical projections and correctly fails closed where the underlying facts are not dated. The remaining Gate C gaps are not ordinary query omissions: several domains do not record the facts needed to reconstruct a past balance or definition. Returning current values for those years would be a regression in historical correctness.

The following work is already present on `main`:

- **Timeline:** PR #345 adds selected-year integrity and avoids presenting unsupported current state as historical fact.
- **Household cash and debt:** dated household wealth and debt ledgers are exposed by `HouseholdEconomy`; missing opening balances remain unknown.
- **Household assets:** `WealthSystem` projects assets only when acquisition, ownership and valuation histories support the requested year. Undated legacy assets are excluded and make historical net worth incomplete.
- **Family:** `FamilyQueries` resolves parent edges, siblings, ancestors, descendants and orphan status from dated intervals and selected-year life state.
- **Government assignments:** `GovernmentQueries` resolves dated appointment intervals. Historical projections suppress mutable current position/role labels and report that definition history is unknown.
- **Education and Religion leadership:** PRs #300 and #301 add selected-year headmaster/teacher and religious-leader projections.
- **Enterprise employment:** PR #347 passes the requested processing year into deceased-worker reconciliation and prevents a later death from ending earlier employment.
- **Selected-year coordinator:** `YearReconciliation` currently has one production stage, `character-life-state` (priority 10), registered by `CharacterCommands`. Data Manager loads the coordinator before CharacterCommands and invokes it when the selected year changes. This stage reconciles only the canonical alive/deceased snapshot; it is not an annual financial or domain-wide replay pipeline. Production registration, selected-year execution, deleted-character exclusion and persistence-failure rollback are now covered by integration tests in `tests/year-reconciliation.test.js`.

PR #347 was merged at `44228ee85f34a5eaec253c6f47c8d83732dfd897`. Its PR-head Node and Chromium checks both passed. The integrated `main` workflow on that exact merge commit also passed: Node **978/978** and Chromium **92 passed, 0 failed, 1 skipped**. The one skip remains the known Story Organiser export/import deferral under INTEROP-01.

## Remaining Gate C gaps

### 1. Personal cash, bank balances and personal debt

**Implemented source contracts:**
- Bank accounts retain their existing dated opening balances and transaction histories. Legacy accounts without a verified baseline remain unknown.
- Personal cash now has an explicit opening balance at the start of a stated year. Dated personal payments and paid transfers are replayed from that baseline. A mismatch with current cash, an undated event, or a request before the baseline makes the result unknown.
- Personal debt now has an explicit opening balance and chronological dated balance snapshots. Character Manager routes debt updates through the canonical CharacterCommands mutation boundary. Untracked generic edits make the historical debt result unknown.

**Legacy data:** Existing cash and debt balances are not backfilled from current values. Users must enter a historically verified opening amount. The app preserves an unknown result until then.

**Consumer integration:** Historical WealthSystem calculations now consume the dated cash and debt snapshots when known, alongside dated bank balances. They no longer permanently classify those two sources as unknown after a valid baseline has been supplied.

**Remaining limitation:** Debt events are recorded as dated balance snapshots, not inferred borrowing or repayment causes. The app does not invent those causes. Historical net worth can still be incomplete because enterprise ownership/equity, residence ownership/valuation and other sources remain unresolved.

**Decision:** Personal cash, bank and debt read models are implemented with honest legacy boundaries. Their verified values now flow into historical net-worth aggregation; they do not activate annual replay on year selection.

### 2. Enterprise ownership, shareholdings and equity

**Implemented source contracts:**
- New enterprises receive dated owner and public/private ownership-type baselines, including an explicit unowned state. Direct owner changes and public/private classification changes append history even when no display name is supplied. Existing succession paths already record dated owner changes.
- New enterprises receive a share-register baseline at founding. Share acquisitions, changes, transfers and removals are replayed from that baseline. The query validates event chains and reconciles the final share state with current shareholder records.
- Equity valuations are projected from dated valuation entries. A backdated valuation no longer overwrites the current latest valuation.

**Consumer integration:** Historical net-worth aggregation now uses the dated owner, shareholder and equity valuation queries. It no longer automatically discards every enterprise as unaddressable. Verified holdings contribute to historical equity.

**Legacy boundary:** Older enterprises without an explicit share-register baseline, complete shareholder event chains, dated owner state or valuation history remain unknown. Current owner/share/value fields are not backfilled into the past. A first valuation only establishes history from its own year onward.

**Remaining limitation:** The enterprise query covers owner identity, public/private ownership classification, shareholding and equity value. Legacy records without dated baselines or complete event chains remain unknown, and other enterprise attributes are not implied to be historically complete. Historical net worth remains incomplete where those source histories are absent.

**Decision:** New enterprise records and supported ownership/share/valuation mutations now have a usable dated read model. Legacy records remain explicitly incomplete until their provenance is established.

### 3. Household asset and liability consolidation

**Finding:** Household cash/debt, personal cash/bank/debt, registered assets, residence ownership/valuation and enterprise equity now have selected-year read models. Completeness is still record-specific: legacy assets, accounts, enterprises and residences may lack dated baselines or complete event chains.

**Current safe behaviour:** The consolidated calculation consumes verified personal and enterprise snapshots, uses dated residence projections when available, and records missing sources. It returns netWorth: null when a required source is unknown. It does not add current residence or enterprise values to an earlier year's result.

**Remaining source work:** Legacy records need explicit verified baselines where possible. Residence histories must continue to distinguish an unknown opening value/owner from a known zero or unowned state. Keep household-owned balances separate from members' personal accounts and avoid double-counting residences or enterprise interests represented in more than one registry.

**Decision:** New personal and enterprise source contracts are integrated. Consolidation is materially stronger but remains incomplete for legacy records and any residence/asset whose dated provenance is missing.

### 4. Government department and position definitions / succession

**Finding:** Government appointment intervals are dated, but department and position definitions (names, descriptions, hierarchy and requirements) are mutable current definitions. Historical assignment projections deliberately hide today's labels rather than claiming they were true in the past.

**Current safe behaviour:** Historical appointment reads retain stable IDs and assignment-time facts. Department statistics mark definition history unavailable and avoid inventing historical position counts or labels.

**Required source contract:** Date department creation, rename, hierarchy/location changes, deprecation and position definition/requirement changes. Record explicit succession/replacement events where a department or office is reorganised. Then project definitions by selected year.

**Decision:** Blocked on dated definition and succession history. Current metadata must remain labelled unknown for earlier years.

### 5. Institutional office assignments

**Finding:** Education headmaster/teacher and Religion leader projections are implemented. The broader institution model does not yet provide a complete dated assignment contract for every institutional office or staffing category.

**Current safe behaviour:** Existing dated leadership terms are projected; unsupported current office assignments must not be presented as historical.

**Required source contract:** Inventory each institutional office category, then persist appointment start/end, reason, institution, role/position identity and source event. Historical projections must preserve unknown start dates as unknown.

**Decision:** Partially implemented; additional office categories require dated source facts before they can be exposed as historical.

### 6. Family-derived status and Timeline consumers

**Finding:** Family edge projections and derived kinship/orphan queries support selected-year intervals and life state. Timeline selected-year behaviour has been corrected by PR #345.

**Remaining verification:** Continue checking each consumer for direct reads of current relationship/family flags where a selected year is available. The read-model APIs are not proof that every UI consumer uses them.

**Decision:** Core read-model foundation implemented; consumer audit remains a verification task, not a reason to weaken the historical query contracts.

### 7. Selected-year reconciliation coverage

**Finding:** The coordinator is not empty in production. It currently registers only `character-life-state`, which projects each character's canonical `isDeceased` flag to the selected year without replaying mortality consequences. Data Manager invokes the coordinator after updating the selected year. The stage persists its batch and restores the previous in-memory flags if persistence fails.

**Current safe behaviour:** The coordinator reports success only when at least one stage is registered and every stage succeeds. No annual processor is attached to year navigation.

**Education progression update:** Annual progression outcomes now capture a versioned source-input snapshot: student academic state, enrollment/degree inputs, institution curriculum and policy, selected degree, life state, and pre-progression subject/literacy proficiencies. This improves auditability and preserves the inputs that produced each outcome. It does not make progression replay-safe: learning mutations are cumulative and do not yet have source-keyed replacement and rollback across later years.

**Education progression update:** Annual progression outcomes now capture a versioned source-input snapshot: student academic state and prior outcomes, enrollment/degree inputs, institution curriculum and policy, selected degree, life state, and pre-progression subject/literacy proficiencies. This improves auditability and preserves the inputs that produced each outcome. It does not make progression replay-safe: learning mutations are cumulative and do not yet have source-keyed replacement and rollback across later years.

**Remaining work:** Add domain stages only when their selected-year outcomes are independently reconstructible, idempotent and rollback-safe. Education progression, financial settlement and other irreversible annual work remain outside the coordinator.

**Decision:** The existing life-state stage is verified. The coordinator is intentionally partial; adding placeholders or invoking the legacy annual pipeline would misrepresent its coverage.

## Explicit non-actions

This closeout audit does not:

- infer personal account balances or debt from present-day values;
- reconstruct missing enterprise owners, shareholder baselines or valuations;
- treat Government payroll credits as treasury-funded payments;
- define tax bases, rates, exemptions or collection destinations;
- invent school-account ownership or institutional funding policy;
- register incomplete stages with `YearReconciliation`;
- remove the legacy annual run lock or claim arbitrary historical replay is safe.

Those items belong to the separate finance, employment and annual-coordinator workstreams. Their unresolved policies and missing data must remain visible as blockers.

## Gate C acceptance decision

**Gate C is not marked complete.** The implemented read models above are retained and verified, but the remaining requirements cannot be satisfied by adding wrappers around mutable current fields. Gate C can close only when the missing dated source contracts are implemented, imported legacy records retain an honest unknown boundary, and the affected consumers are covered by selected-year regression tests.

Until then, historical summaries must distinguish known values from unknown values and must not report a complete net worth, department definition, office assignment or enterprise interest when its source history is incomplete.


### 8. Personal cash history

**Implemented:** Character Economy now supports an explicit, one-time opening cash baseline (balance at the start of a stated year). The Character Manager exposes this as a deliberate data-entry action; it does not infer a past opening balance from today's cash.

Historical cash is reconstructed from dated personal cash transactions and paid character transfers. Bank-account movements are excluded from cash and continue to be reconstructed through the account ledger. Reversals are represented by their compensating transaction and therefore participate in the same reconstruction.

**Integrity guard:** A cash snapshot is reported as known only when an explicit baseline exists, the requested year is not before it, every relevant transaction has a valid year and amount, and replaying the dated cash events reconciles exactly (to cent precision) with the current character cash. If a generic character edit or another untracked mutation changes cash, the historical cash result becomes unknown rather than silently returning a fabricated balance.

**Legacy data:** Existing characters remain unknown until a historically verified opening balance is entered. The baseline cannot be silently replaced. The baseline fields survive storage normalization.

**Personal debt:** Character Economy also supports a verified opening debt baseline and chronological dated balance snapshots. Character Manager routes debt changes through this contract and the canonical CharacterCommands mutation boundary. A debt snapshot is known only when the baseline and all dated snapshots are valid and the latest recorded balance reconciles with the current character debt. Untracked generic edits therefore make the historical debt result unknown. Debt events are recorded as balance snapshots rather than inferred borrowing/repayment causes; the app does not fabricate those causes. Both cash and debt remain unknown for legacy characters until their opening amounts are explicitly verified. Neither is attached to year navigation as an annual replay stage.
