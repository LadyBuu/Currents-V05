# ANNUAL-01 Gate B — Historical Household Heirs and Source-Keyed Inheritance

## Historical read model

`HouseholdQueries.getHouseholdHeirs` evaluates household members, biological children and siblings at the requested reference year. It does not borrow today's `isDeceased` flag for historical eligibility and does not treat a current member who joined after the death year as an heir from that earlier year.

`getHouseholdsHeadedBy(characterId, { referenceYear })` resolves headship from the dated membership/head projection instead of only inspecting the current `members[].isHead` flag. The no-reference-year compatibility path remains available for ordinary current-state callers.

## Source identity and lifecycle dispatch

PR #319 gives each newly recorded death a stable source identity, `death:<characterId>:life-<n>`, stored on the dated death life event and returned by `CharacterCommands.markDeceased`. The ID is propagated through the named death cascade. Legacy death events without a stored ID receive a deterministic fallback identity when their consequences are retried.

Household inheritance is dispatched before `HouseholdCommands.handleCharacterDeath`. This lets the source-keyed successor/headship event be written before the household death handler builds its selected-year projection. The household handler then sees the effective-year successor rather than applying a second succession.

## Transaction contract

`HouseholdAssignment.processHouseholdInheritanceOnDeath` now delegates each eligible household to a synchronous `CrossDomainTransaction` over Household and Character state.

The transaction:
- snapshots the canonical household and heir character before mutation;
- writes source-keyed membership history, headship history and an inheritance record;
- reactivates a vacant household only, while refusing to reopen a closed or otherwise inactive household;
- persists once after all staged changes succeed;
- restores both domain snapshots and discards staged notifications if apply or persistence fails;
- publishes household and character notifications only after persistence succeeds.

The source ID is recorded in `household.inheritanceHistory`, `household.headHistory`, the new member record, the heir's `householdHistory` entry, and any source-keyed status event. Repeating the same source/year is idempotent. Correcting the death year updates the original source-keyed records only when no conflicting headship or membership event lies between the old and corrected years. It does not substitute a different heir if the original heir is no longer eligible in the corrected year.

A new inheritance is applied only for the current world year. An already-applied source event can be corrected historically. A failed correction leaves the existing later facts intact.

## External-household heir and enterprise succession

An external heir who has no existing household can be admitted to the deceased household as its head. The household remains the legal owner of its household-owned enterprises because legal ownership has not changed.

When the selected external heir already belongs to a different household, the approved policy is **enterprises follow heirs**. The heir remains in their existing household; the deceased household is not merged, its other members are not moved, and unrelated assets are not transferred. `IndustryCommands.transferHouseholdEnterprisesToHeir` transfers only enterprises legally owned by the deceased household to the heir's existing household. Each ownership event is keyed to the death source and effective year, and the enterprise records and both household reverse indexes are committed together with rollback on failure. Repeated requests are idempotent and corrected death years update the matching succession event only when ownership chronology remains unambiguous.

The household inheritance dispatcher invokes this enterprise-only transaction for an external heir who already has a household. It does not create dual membership or evict the heir. A missing Industry command, inconsistent reverse index, intervening ownership event, apply failure or persistence failure is reported as an inheritance failure rather than treated as a completed estate settlement. Residence occupancy remains estate-held after the death, including the last member's death, until an explicit source-keyed end or reassignment is recorded.

The enterprise ownership event also retains the selected `heirId`. If the household death handler has since changed the deceased's headship, a corrected death retry can rediscover the original source household through the enterprise's source-keyed ownership history and reuse the original heir. It does not select a replacement heir based on the later household roster. Legacy enterprise events that predate the stored `heirId` are detected but fail closed on retry rather than guessing or substituting a new heir.

When no eligible heir exists, the inheritance handler leaves household status and residence occupancy unchanged. The ordinary household death handler still processes the dated death consequences; it does not invent an estate or occupancy policy.

## Verification

PR #315 restored the no-reference-year heir lookup compatibility path. PR #317 added the no-mutation refusal for an external heir who already belongs to another household. PR #319 added source-keyed lifecycle dispatch, the Household/Character transaction, idempotent retry, corrected-year updates and rollback coverage. PR #328 adds external-household enterprise-dispatch success/failure tests and a multi-life lifecycle regression.

The integrated PR #319 head `fd0196a89138ba01ca4523508c2bbde2f3439544` passed:
- Node: **912/912 passed**.
- Chromium: **92 passed, 0 failed, 1 skipped**.

The one skipped browser case remains the Story Organiser export/import deferral under INTEROP-01.
