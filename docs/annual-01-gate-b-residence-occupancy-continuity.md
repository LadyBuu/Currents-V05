# ANNUAL-01 Gate B — Residence Occupancy Death and Resurrection Episodes

## Policy boundary

Residence occupancy is attached to a household or other occupant, not to the household head. Death of one member does not end household occupancy. Death of the last member also does not automatically vacate the unit: the household estate may retain the residence pending administration or explicit transfer.

The new APIs below are primitives for an explicit estate/residence decision. They are not registered as automatic lifecycle death handlers.

## Source-keyed end

`ResidenceSystem.endOccupancy(occupancyId, endYear, reason, options)` remains backward compatible with existing three-argument calls.

When the caller supplies `options.sourceEventId`, the end is recorded as a character-death consequence. A repeated request for the same source event is idempotent. A corrected death year can update that exact death-sourced end, but cannot rewrite a manual ending or an end sourced from another event.

## Resurrection episode

`ResidenceSystem.reopenOccupancyAfterResurrection(occupancyId, startYear, deathSourceEventId, resurrectionSourceEventId)` creates a new occupancy episode for the original occupant after a matching death-sourced end.

It does not extend or erase the original interval. Repeated resurrection requests with the same source event are idempotent. A mismatched death source or an overlapping occupancy in the same residence/unit fails closed.

A death-year correction is rejected if it would extend the original occupancy interval into an already-recorded resurrection episode.

These APIs update the dated `residenceOccupancies` ledger used by historical occupancy projections. They do not by themselves mutate legacy `unit.householdId` or the Household reverse index. A current-state vacancy or reassignment must still use the existing ResidenceSystem unit commands as a separately coordinated operation; the ledger write is not a substitute for that canonical mutation.

## Deliberate non-automation

No death cascade calls these APIs automatically. The continuity policy is to retain the existing household occupancy as an estate-held occupancy until an explicit, source-keyed end or reassignment is recorded. Death alone never evicts other members or vacates the estate. This prevents a historical correction from overwriting a later residence assignment.

## Verification

`tests/residence-occupancy-death-continuity.test.js` covers source-keyed correction, manual-end protection, separate resurrection episodes, idempotency, source mismatch, overlap conflict, and correction across a later resurrection.
