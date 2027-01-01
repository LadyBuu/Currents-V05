# ANNUAL-01 Gate B — Household and Residence Death Continuity

## Scope of this implementation slice

This change closes a missing dispatch edge in the character death cascade: the existing household death command was implemented and historically aware, but was not invoked by `CharacterLifecycle`.

The lifecycle now dispatches `HouseholdCommands.handleCharacterDeath(characterId, deathYear)` alongside family, rank and employment consequences. Its result is checked by the existing cascade contract, so household reconciliation failures are surfaced as partial death-cascade failures rather than silently ignored.

## Household consequences now reached by the lifecycle

The dispatched command already:
- resolves membership and life state at the effective death year;
- records household head succession without overwriting later head history;
- avoids using today's deceased flag to decide who was alive at the historical death year;
- records terminal household wealth only when the last household member dies in that year;
- preserves current wealth where later financial or membership facts make zeroing unsafe;
- ends dated household duties only where their start/end chronology supports the death consequence;
- leaves undated historical duties untouched rather than inventing a start date.

## Residence policy boundary

Residence occupancy is recorded against a **household**, not an individual household head. A member's death therefore does not, by itself, end the household's residence occupancy. If the last household member dies, the household estate may still own, occupy, lease, or be administered from that residence.

This slice deliberately does not vacate units or end household occupancy automatically. That would silently choose an estate policy and could erase a later occupancy episode during a historical correction. Residence occupancy remains until an explicit residence/estate action ends it. The residence occupancy ledger already stores dated start/end intervals; a later slice must add source-keyed death/estate closure and resurrection/reopening semantics only after the estate policy is explicit.

## Enterprise policy boundary

Household-owned enterprises remain owned by the household when its head dies. The death of a household member does not change the enterprise's legal owner. Transfer to an external heir's household is an explicit inheritance decision, not an automatic side effect of death.

Character-owned enterprise succession is also an explicit decision (inherit, sell, takeover, or close). The existing `IndustryCommands.resolveOwnerDeath` transaction is atomic across enterprise records and sale proceeds, but it does not yet accept an effective death year or write a source-keyed owner-succession fact. That is still open in Gate B; do not infer a successor or backdate an unproven transfer.

## Verification

New regression coverage in `tests/household-death-dispatch.test.js` verifies:
- the household handler receives the exact death year;
- household handler failure is surfaced by the lifecycle dispatch;
- optional load-order compatibility remains intact when household modules are absent.

This implementation slice is not the completion of Gate B. Enterprise owner-succession chronology and source-keyed residence estate occupancy remain open.
