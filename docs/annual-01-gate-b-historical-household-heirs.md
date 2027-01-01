# ANNUAL-01 Gate B — Historical Household Heir Projection

## Historical read model

`HouseholdQueries.getHouseholdHeirs` now evaluates household members, biological children and siblings at the requested reference year. It no longer borrows today's `isDeceased` flag for historical eligibility and no longer treats a current member who joined after the death year as an heir from that earlier year.

`getHouseholdsHeadedBy(characterId, { referenceYear })` now resolves headship from the dated membership/head projection instead of only inspecting the current `members[].isHead` flag.

## Mutation safety

`HouseholdAssignment.processHouseholdInheritanceOnDeath` is still not safe for historical replay. It mutates current household membership/headship/status and its external-heir workflow is not source-keyed. It now fails closed when the requested death year is not the current world year, before querying or mutating household rosters.

This is deliberate. The read model can answer who was eligible and which households the deceased headed in a past year, but the mutation path must not rewrite today's household roster based on an old death without source-keyed membership/headship events and correction/reversal semantics.

## Verification

`tests/historical-household-heirs.test.js` covers:
- historical headship lookup;
- exclusion of members who joined after the selected year;
- inclusion of members/relatives who were alive in the selected year despite dying later;
- exclusion of relatives who had already died by that year;
- fail-closed historical inheritance mutation before any roster query or write.
