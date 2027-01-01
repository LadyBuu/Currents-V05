# ANNUAL-01 Gate B — Household and Residence Death Continuity

## Household death dispatch and inheritance ordering

The CharacterLifecycle named death cascade dispatches household inheritance before `HouseholdCommands.handleCharacterDeath`. This order allows a source-keyed inheritance transaction to write the selected-year headship and membership facts before the household death handler projects who was head and alive at the death year.

Each new death life event has a stable `sourceEventId` and passes it through the cascade. Household inheritance is a synchronous Household/Character cross-domain transaction with canonical snapshots, one durable save, rollback on failure, and post-commit notification publication.

Supported inheritance cases:
- an eligible heir who is already a member of the deceased household can succeed to headship;
- an eligible external heir with no existing household can join the deceased household as head;
- a repeated source/year is idempotent;
- a corrected death year updates the original source-keyed membership/headship/inheritance records when no intervening facts conflict;
- a persistence failure restores both household and character state;
- an external heir who already belongs to another household is refused before either household changes.

No eligible heir does not automatically make a household vacant. A closed or otherwise inactive household is not reopened by inheritance.

## Household consequences now reached by the lifecycle

The dispatched household handler:
- resolves membership and life state at the effective death year;
- records household head succession without overwriting later head history;
- avoids using today's deceased flag to decide who was alive at the historical death year;
- records terminal household wealth only when the last household member dies in that year;
- preserves current wealth where later financial or membership facts make zeroing unsafe;
- ends dated household duties only where their start/end chronology supports the death consequence;
- leaves undated historical duties untouched rather than inventing a start date.

## Residence policy boundary

Residence occupancy is recorded against a **household**, not an individual household head. A member's death therefore does not, by itself, end the household's residence occupancy. If the last household member dies, the household estate may still own, occupy, lease, or be administered from that residence.

The continuity policy is to retain the household's existing occupancy as an estate-held occupancy after a member's death, including the last member's death, until an explicit source-keyed end or reassignment is recorded. Residence occupancy end/correction and resurrection-episode APIs remain explicit operations, not automatic death handlers. Any later end or reassignment must not erase a later occupancy episode.

## Enterprise policy

Household-owned enterprises remain owned by the household when its head dies and the heir joins that household. When the heir already belongs to another household, the approved rule is **enterprises follow heirs**: only the deceased household's enterprises transfer to the heir's existing household. No household merge, dual membership, eviction, unrelated member transfer or unrelated asset transfer occurs. The transfer is source-keyed and transactional across Enterprise ownership and both household reverse indexes; failures roll back and are surfaced by the death cascade. Character-owned enterprise succession remains a separate explicit decision handled by the source-keyed Industry transaction described in the [enterprise owner succession audit](annual-01-gate-b-enterprise-owner-succession.md).

## Verification

- PR #310 connects the household death handler to CharacterLifecycle and verifies exact-year propagation and failure reporting.
- PR #313 adds source-keyed residence occupancy end/correction and separate resurrection occupancy episodes.
- PR #315 restores current heir lookup compatibility.
- PR #317 refuses unsafe external-heir household moves before mutation.
- PR #319 adds source-keyed household inheritance dispatch and transaction.

The integrated PR #319 head passed Node **912/912** and Chromium **92 passed, 0 failed, 1 skipped**. The one skip is the deferred Story Organiser export/import case under INTEROP-01.
