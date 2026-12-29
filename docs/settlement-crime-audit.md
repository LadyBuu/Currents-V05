================================================================================
STILL WATERS — SETTLEMENT AND CRIME MODULE AUDIT
================================================================================

Audit date: 2026-11-27
Scope: Settlement Manager integration and the Crime/Vendetta subsystem in
Currents-V05. This is a source review, not a browser-driven runtime test.

Existing subsystem documentation:
  - modules/settlement/settlement-docs.txt
  - modules/crime/crime-docs.txt

This addendum records the focused integration review and findings. It does
not replace either subsystem document.

1. ARCHITECTURE SUMMARY

Settlement data is owned by the Settlement domain. Its crime-rate query
(js/settlement/settlement-crime-queries.js) derives a rate from settlement
inputs; it does not own incident records.

Crime incidents and vendettas are owned by CrimeState
(js/crime/crime-state.js), with CrimeCommands orchestrating side effects and
persistence, CrimeLawIntegration evaluating legal consequences, and
CrimeQueries providing read-only statistics.

The Settlement Manager's crime tab
(js/tabs/settlement-crime-tab.js) is a presentation/integration layer. It
combines settlement crime-rate information with CrimeQueries incident and
vendetta lists, household membership, and modal entry points.

2. SETTLEMENT CRIME TAB BEHAVIOUR

- Incident list: reads crimes for the selected location only through
  CrimeQueries.getCrimesByLocation(locationId). It intentionally does not
  include incidents from child locations. This is documented in the tab's
  source comment and should be treated as a product-scope decision.
- Vendetta list: enumerates households at the selected settlement and its
  sublocations, then unions their unresolved vendettas by vendetta ID.
  This can show an internal feud or a feud between a local household and an
  outside household. The create-vendetta action is narrower: it receives
  only household IDs enumerated for the selected settlement.
- Household enumeration de-duplicates household IDs and sorts by name.
  If sublocation enumeration fails or returns no usable IDs, it falls back
  to the selected location only. This fallback may omit households in
  descendants; it avoids throwing but can produce an incomplete list.
- Vendetta lookup requests includeResolved:false. Resolved vendettas are
  therefore not shown in this tab.
- The tab delegates modal mutations and requests a tab refresh through its
  completion callback. It does not subscribe directly to SettlementState.

3. CRIME STATE INTEGRITY CHECKS

CrimeState.validateIntegrity() checks:
- crime record IDs and duplicate/index consistency;
- year and solved/solvedAt consistency;
- vendetta status and lifecycle timestamps;
- escalation threshold consistency;
- death-entry shape/year;
- references from vendettas to household IDs;
- consistency of derived crime and vendetta indexes.

The integrity check does not, in the reviewed implementation, validate every
crime's locationId, perpetratorId, or victimId against live records. It also
does not validate each vendetta death's character/household references.
These are potential audit-coverage gaps, not proof that stored data is
currently corrupt.

4. FINDINGS / RISKS

S1 — Settlement vendetta list can be incomplete when descendant lookup fails.
Severity: low / conditional.
The tab falls back to [locationId] if getAllSubLocationIds throws or yields
an empty/invalid result. If the settlement has descendants containing
households, the displayed vendetta union will omit those households.
Recommendation: surface a partial-data warning when the fallback is used,
or distinguish “no descendants” from “descendant query failed.”

C1 — Crime integrity validation omits several live-reference checks.
Severity: medium / data-audit coverage.
The validator checks vendetta household references, but does not check crime
location/perpetrator/victim references or vendetta death participant
references. Deleted characters or locations could therefore remain embedded
in crime history without this validator reporting them.
Recommendation: add reference checks that explicitly distinguish live
foreign keys from intentional historical snapshots. Do not blindly delete
historical records: crime/vendetta records preserve names and may be
narratively meaningful after a character or location is removed.

C2 — Settlement crime incidents are location-local, not subtree-wide.
Severity: informational / expected behaviour.
A settlement view does not aggregate incidents from child locations, unlike
its household-based vendetta union. This is intentional per source comments,
but may surprise users who interpret “settlement crime” as all subordinate
places.
Recommendation: retain the current behavior if intended; label the scope in
the UI. If changing it, aggregate descendant IDs and de-duplicate incident
IDs explicitly.

The former C3 null-law hazard has been removed from the findings because source inspection confirms the fix is implemented. Its regression tests are present but have not been run; this is a source-level closure only.


5. DATA-LIFECYCLE NOTES

- CrimeState owns canonical crime/vendetta arrays and indexes; callers should
  use CrimeCommands/CrimeState APIs rather than directly editing arrays.
- CrimeState mutation primitives mark data dirty; CrimeCommands owns workflow
  commit behavior, and CrimeCommands.persist() is the domain persistence
  boundary.
- Vendetta household IDs are referential fields. Household deletion must
  either block while referenced, explicitly detach/resolve references, or
  preserve an intentional historical representation. Leaving a dangling ID
  without a declared policy is not safe.
- Snapshot names (for example perpetratorName, victimName, household names)
  are intentionally historical and should not be refreshed from live data.
- The Settlement Manager's crime-rate calculation and the Crime subsystem's
  incident records are distinct concepts. Wiping or recalculating one must
  not silently erase the other.

6. VERIFICATION LIMITS

Reviewed source files include the Settlement Manager HTML, settlement crime
tab/helpers/bootstrap, settlement crime query, crime state/commands/queries,
vendetta compatibility shim, and the existing settlement/crime subsystem
documentation.

No browser interaction or automated test suite was run as part of this source review. The source-level regression tests for the no-settlement crime-recording policy and its failure boundary remain unexecuted. The remaining conditional risks should be confirmed with populated-data tests using a settlement with nested locations, a missing descendant query, and deleted character/location references.
================================================================================


================================================================================
REPOSITORY AUDIT RECONCILIATION — 2026-12-05
================================================================================

This focused report remains a dated source-review addendum. The repository
remediation sequence is maintained in docs/repository-audit-action-plan.md.

Correction to the earlier integrity-coverage finding: the current
js/core/integrity.js now contains finders and repairers for dangling crime
perpetrator/victim/location references, vendetta character/household
references, and vendetta death victim/killer references. The 2026-11-28
overall audit already recorded that source-level change. Therefore the older
C1 statement in this report that these references are not checked is stale.
The crime-reference coverage gap is closed at source level, subject to tests
and populated-world verification. Do not remove historical snapshot names or
prose when repairing live ID fields.

The location-local incident list and settlement/sub-location vendetta union
remain distinct scopes. Their product meaning should be retained or changed
only through an explicit UI/product decision, not as an incidental cleanup.

No browser interaction or automated test execution was performed during this
documentation reconciliation. The nested-location fallback, partial-result
signalling, incident/vendetta scope labelling, and current regression tests
remain to be verified against representative data.
================================================================================


================================================================================
SETTLEMENT CALCULATION AND USER-GUIDE CROSS-REFERENCE — 2026-12-29
================================================================================

The current user-facing Settlement Manager guide is:
  docs/settlement-manager-guide.md

It documents the live calculation rules for prosperity, crime rate, religious
unity, financial income/expenses, efficiency, debt ratio, rank upgrades, and
the user workflows for changing rates, spending, justice/watch, debt, features,
specialization, religion policy, education, and residences.

Important interpretation notes for this audit:

- Settlement crime rate is a derived rate (baseline 0.05, modified by
  settlement inputs, then clamped to 0.01–0.8). It is not a crime incident
  count and a legacy stored crimeRate value is ignored.
- The Settlement Crime tab's incident list is scoped to the selected Location
  only. Its vendetta aggregation can include households in descendant
  Locations. Do not describe those lists as having identical scope.
- Crime rate uses the stored baseProsperity input to avoid a circular
  dependency. Calculated prosperity separately reads the crime rate.
- Justice severity multiplies the intermediate crime rate by
  1 - (crimeFactor × 0.3); current factors are defined in
  SettlementGovernmentDefinitions.
- Prosperity, religious unity, employment, and other Settlement statistics
  are subtree aggregates where their query contracts specify. Legacy
  overlapping Settlement records can therefore produce overlapping totals.
- The financial report is a read-only estimate. Annual settlement processing
  currently applies debt interest only; it does not collect the estimated
  taxes, pay the estimated expenses, or apply surplus to treasury wealth.

This addendum does not change the incident or vendetta scope decisions above.
For exact implementation details, consult the source query modules and the
Settlement subsystem reference. If source formulas change, update the
user-facing guide and subsystem documentation in the same commit.

================================================================================
END OF SETTLEMENT GUIDE CROSS-REFERENCE
================================================================================
