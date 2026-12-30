# Historical Snapshot and Reprocessing Architecture

**Date:** 2026-12-30  
**Status:** Architecture baseline for implementation  
**Parent task:** ANNUAL-01 — Replace irreversible annual processing with year-addressable historical state

## 1. Product semantics

The selected world year is a historical context, not a one-way simulation cursor.

Each year is a living, editable snapshot: users may return to an earlier year to add or correct records, and the application must show the world as it stood in that year. Moving backwards is a navigation/bookkeeping operation. It does not erase later events or imply that they did not happen.

Examples:

- A character born in 1900 and dying in 1920 is alive in 1919, has the recorded death in 1920, and is dead in 1921.
- Selecting 1919 again makes that character alive in the resolved 1919 state. Selecting 1921 makes them dead again.
- A salary, tax, tuition charge or recurring payment belongs to its effective year. Returning to an earlier year must show the earlier financial state, not carry later payments backwards.
- Editing a 1920 source record and recalculating 1920 must update the 1920 outcome without duplicating payments or corrupting 1919/1921.

The system must preserve later records while resolving the selected year's state. It must not implement historical navigation by reversing committed history or by permanently mutating one undated current-state object.

## 2. Architectural distinction

Three concepts must remain separate:

1. **Dated source facts:** user-authored events and intervals, such as birth, death, employment start/end, residence occupancy, appointment, relationship start/end, enrolment and contract terms.
2. **Resolved historical state:** a read model calculated for a requested year from applicable source facts and rules.
3. **Year-specific derived outcomes:** results that require calculation or persistence, such as annual payroll, taxes, recurring transfers, tuition, enterprise results and treasury movements.

Changing the selected year selects a different resolved state **and triggers reconciliation for that selected year**. Year selection is therefore the normal entry point for year-dependent processing, not a passive viewing filter.

Reconciliation must not be a chain of irreversible additive mutations. Each migrated domain stage must calculate or reconcile its own outcomes against the current source facts, using stable operation identities and explicit correction semantics. Re-selecting the same year is valid and must be safe. A global "year already processed" lock is not acceptable.

When a user edits a source record that affects a year, that year's reconciliation must also be available on demand. The selected-year transition and explicit same-year recalculation use the same reconciliation contract. The application must not pretend an unmigrated legacy stage is safe to run merely because it has been placed behind the new coordinator.

## 3. Initial source inspection

### 3.1 Time and age

`js/core/time.js` is already a useful pure temporal foundation: it validates explicit years, resolves the selected world year, calculates age, and provides inclusive year-range helpers.

However, `calculateAge(birthYear, isDeceased, deathYear, currentYear)` accepts a permanent boolean as an input. When callers pass a character's stored `isDeceased` value, that flag can override the selected historical year. The function therefore does not independently resolve mortality from a death year.

`getAgeAtEvent` similarly checks `char.isDeceased === true` before applying its death cap. A character whose death is recorded in a later year can consequently be treated as deceased for an earlier event if the stored flag is true.

The intended rule is year-based:
- not born when selected year is before birth year;
- alive when selected year is on or after birth and before death;
- deceased when selected year is on or after the death year.

The exact same-year convention must be consistent across character visibility, age, eligibility and event validation. Existing records with `isDeceased` but no valid `deathYear` require a compatibility/repair policy; they must not be silently assigned an invented date.

### 3.2 Character lifecycle

`js/character/character-lifecycle.js` currently describes mortality as a multi-year simulation that delegates death to `CharacterCommands.markDeceased` and dispatches cross-domain cleanup to family, relationship, rank and location handlers.

That is a real-world mutation workflow, not a historical snapshot resolver. If those handlers permanently close relationships, remove appointments or rewrite current assignments, moving to an earlier year cannot reliably restore the earlier state.

Mortality generation and historical death resolution must be separated:
- a generated or user-entered death is a dated source fact;
- historical reads derive whether the character is alive in the selected year;
- consequences must be dated or derived, not irreversible undated cleanup.

Any random mortality outcome must be recorded with a stable event identity and effective year. Recalculating the same year must not roll a different death merely because the user reopened the year. Editing or removing a generated event must be an explicit source-record correction.

### 3.3 Annual financial processing

`js/settlement/settlement-annual-processor.js` applies annual debt interest and appends a transition to `annualHistory`. Its documented model is an incremental mutation of current debt and wealth. It does not yet provide a general historical balance resolver or a safe reconciliation model for changed inputs.

The wider annual pipeline combines lifecycle, salary, tuition, education, household, industry, residence and settlement stages. These stages have different mutation semantics. They cannot safely share one permanent year lock, nor can they all be made repeatable merely by deleting that lock.

Financial state needs a year-specific source/outcome model. A selected year's closing balance must be reproducible from its opening state and the transactions effective in that year. Corrections must not duplicate receipts or expenses, and later-year balances must remain intact.

The exploratory canonical-ledger proposal is not an approved requirement. The product goal remains a lightweight, explainable simulation, not a universal double-entry accounting platform.

### 3.4 Existing historical mechanisms

The repository already contains dated or historical mechanisms in several domains, including employment history, residence occupancy/history, relationship records, settlement feature history, and backdated disaster filtering. These should be reused where their semantics are sound.

The DISASTER-01 work demonstrates why historical existence matters: later-created entities must not be affected by earlier events. It is a useful precedent, but it does not establish a universal historical-state contract for every domain.

## 4. Target contracts

### 4.1 Historical resolver

Introduce a shared, pure year-resolution contract before broad UI migration. Conceptually:

`resolveEntityAtYear(entity, year)`

It must:
- require a valid explicit year;
- use effective start/end dates with documented inclusive/exclusive boundaries;
- return a derived view without mutating canonical source records;
- distinguish not-yet-existing, active, ended and deceased states where relevant;
- preserve source IDs so actions can target canonical records;
- avoid treating missing dates as proof that an entity existed in a backdated year.

Domain-specific resolvers should own their rules. A shared temporal utility should provide validation and interval semantics, not contain every domain's business logic.

### 4.2 Character lifecycle

Character existence is determined by birth and death years, not by a global boolean alone. The legacy `isDeceased` field may remain temporarily for compatibility, but must not be the authority for historical reads when a valid `deathYear` exists.

Death-related family, relationship, rank, location and employment effects must either:
- be represented as dated source events/intervals and resolved for the selected year; or
- be derived in historical read models from the dated death event.

Do not run irreversible cleanup handlers just because the user selected a year after a death.

### 4.3 Historical employment, residence and relationships

Records with start/end years must be filtered against the requested year. Reassignment should close one interval and open another rather than overwrite the only current assignment. The historical resolver must not use current membership/assignment as evidence of past membership/assignment.

Existing records lacking effective dates need an explicit legacy fallback. Do not silently invent historical dates.

### 4.4 Annual outcomes and finances

Annual processing becomes a year-specific calculation/reconciliation operation:
- input: explicit year, scope and source-data revision/context;
- output: structured per-domain results and stable operation references;
- repeat execution: safe and deterministic for unchanged inputs;
- changed inputs: update/reconcile only affected outcomes for that year;
- later years: preserved and not silently rewritten;
- failure: report partial work and allow safe retry.

A permanent year-level lock is replaced by per-operation identity and reconciliation. This does not mean every historical transaction is freely overwritten. Committed outcomes need explicit correction semantics, but the application must support ordinary bookkeeping edits to historical source data and recomputation.

### 4.5 Navigation

Changing `masterData.data.currentYear` selects the context and triggers the selected year's registered reconciliation stages. It must not:
- reverse payments by deleting or undoing later-year records;
- delete later records;
- resurrect a character by rewriting their canonical record;
- reroll mortality or random events;
- append duplicate payments or collections on every selection.

Historical views resolve from dated records. Reconciliation updates the selected year's derived outcomes. A migrated stage must be repeatable and corrective, not blindly additive. Until a domain stage has that contract, it must remain outside automatic reconciliation.

## 5. Migration strategy

Do not replace the entire annual pipeline in one change. Migrate by domain with compatibility tests:

1. Establish shared temporal interval and historical-resolution contracts.
2. Correct character existence/age resolution and add regression tests for moving 1919 → 1921 → 1919 → 1921.
3. Add a selected-year reconciliation coordinator and connect year selection to it. Only explicitly migrated safe stages may register.
4. Convert death consequences from permanent cleanup to dated/derived effects, preserving existing relationship and succession rules.
5. Audit employment, residence, relationship, education and institutional assignments for overwritten current-only state.
6. Introduce year-specific outcome reconciliation and stable operation identities for financial stages.
7. Migrate each annual stage into the coordinator with truthful per-stage results and retry semantics.
8. Remove obsolete annual UI, year locks and legacy orchestration only after all callers and tests have migrated.

Each stage must preserve existing imported worlds and define how undated legacy records are interpreted. No broad schema migration should be introduced until compatibility fixtures and rollback/repair behaviour are specified.

## 6. Required regression scenarios

- A character with deathYear 1920 is alive in 1919, deceased in 1920 and 1921, and alive again when the selected year returns to 1919.
- A character born after the selected year is not treated as an existing resident, employee, partner or student.
- A death recorded later does not terminate a relationship or appointment in an earlier year.
- Moving between years never changes canonical death, birth, employment or relationship source records.
- Recalculating an unchanged year does not duplicate salary, tax, tuition, recurring transfer, interest or other transactions.
- Editing a source record for one year changes the corresponding derived outcome without changing unrelated years.
- A later-year payment does not appear in an earlier-year balance.
- A failed year recalculation can be retried without duplicating already successful operations.
- Legacy records with missing dates follow explicit, tested compatibility rules.

## 7. Immediate implementation boundary

The initial pure character-state helper and repository-wide caller inventory are complete. The first character read-model slice is now implemented: `CharacterQueries.getCharacterAtYear` and `getAllCharactersAtYear` produce defensive projections for an explicit year, and `CharacterLifecycle` exposes explicit-year age/life-stage/age-group/elderly helpers. These APIs resolve death from the dated death record and do not mutate canonical character data. Existing current-year APIs remain in place for compatibility and are not yet guaranteed historical.

 The next code boundary is the selected-year reconciliation coordinator. It is connected to the year selector, but deliberately does not invoke the legacy annual pipeline. Domain stages must register only after their calculations are proven repeatable and corrective.

The coordinator is infrastructure, not proof that the domains have migrated. Character, finance, education, mortality and other stages still need explicit adapters and historical-state tests. This gives the application a safe migration seam without falsely claiming that the whole application is already historically reversible.


## Historical relationship read-model slice

`RelationshipQueries.getForCharacterAtYear(characterId, year)` and `getActiveForCharacterAtYear(characterId, year)` now expose relationships that existed during an explicitly selected year. They deliberately derive activity from `startYear` and `endYear`, not the mutable present-day `status` field. The end year is inclusive, because a relationship terminated by a death recorded in year N existed during that year. Legacy records with no start year remain eligible; future starts and past end dates are excluded. Results are defensive copies and do not mutate canonical records.

This is a read-model foundation only. It does not yet change the destructive death cascade, current-state query behaviour, or any UI consumer. Those callers must be migrated deliberately, with domain-specific handling for relationship types and their consequences.


### Expanded year-aware relationship query surface

Relationship query filtering now accepts an explicit `year` option across the existing query families (`getBetween`, `getForCharacter`, `getByType`, and `getAll`). Convenience methods `getBetweenAtYear` and `getAllAtYear` are also exposed. Year filtering uses the same inclusive dated-interval rule and ignores the current mutable status when deciding whether a record existed in the requested year. Invalid years produce empty results. Existing current-state calls without `year` retain their previous semantics.

This expands the read model, but it does not yet replace the death integration's writes. The next migration needs to move relationship consumers onto year-aware reads before disabling relationship termination on death. Apprenticeship termination is a separate domain side effect and must not be silently treated as an ordinary relationship edge.


## Historical professional relationship projections

The professional relationship read model now exposes `getProfessionalRelationshipsAtYear(characterId, year, options)` and `getProfessionalRelationshipsBetweenAtYear(aId, bId, year, options)`. These return employment, apprenticeship, mastership and guild-membership projections whose dated intervals include the requested year. A record ended in a later year is represented as ongoing in the historical projection; the canonical relationship's current status is not changed. End years are inclusive and missing start years remain compatible with legacy undated records. Invalid years return an empty collection.

This is still a read-model slice. Existing consumers and the death cascade have not been globally migrated, and apprenticeship termination still has its own lifecycle consequences. Do not disable the death handler until those consumers and side effects have their own dated historical representation.


## Historical government appointment projections

`GovernmentQueries.getAssignmentsForCharacterAtYear(characterId, year)` now returns appointments whose dated intervals include the requested year. It reads the full assignment history rather than relying on the present-day active-only index, and returns a projection with `isActive: true` and `snapshotYear` for that historical context. End years are inclusive. The canonical assignment, including its later `endYear` and `endReason`, remains unchanged. This provides a historical read path for government office appointments; current UI consumers and the death-release handler have not yet been migrated.


## Selected-year relationship and government UI consumers

The Character Friendship and Romance view models now pass the selected year into their domain queries. Historical projections classify a relationship as ongoing when its end year has not yet been reached, and as ended/widowed only after that year. The view models also resolve partner mortality with `CharacterQueries.getCharacterAtYear`, avoiding present-day death flags in earlier snapshots. Friendship and romance query calls without a year retain current-state behaviour.

The Government History tab now projects leader assignments and department appointments into the selected year. Future appointments are excluded, later-ended appointments remain active in earlier snapshots, and character age/death display is resolved against that same year. These are read-only projections; canonical assignments and death records are unchanged.

This migrates the principal Character relationship tabs and Government History tab, not every consumer. Other relationship panels, government statistics/succession logic, and the destructive death handlers still require audit and migration. In particular, death-triggered apprenticeship termination remains a domain operation and cannot be removed merely because its relationship edge is now queryable historically.


## Historical relationship and government UI migration details

The selected-year relationship tabs show relationships that began on or before the snapshot year, not only those still active in that year. This is intentional: the former-relationship section must continue to show relationships that ended before the selected year. Their status is derived from the dated end year. A relationship ending after the selected year is presented as ongoing, with its future end date hidden; once the selected year reaches/passes that end date, its recorded terminal status is shown. Canonical records are untouched.

The Government History tab keeps all leadership records that began by the selected year so former leaders remain visible, while excluding future leaders. It derives whether each leader is current in the selected year. Department officials are filtered to appointments whose intervals include that year. Future end dates are hidden in the snapshot projection, and character ages/death states are resolved against the same year. The generic government appointment query also hides future end dates in its historical projection.

A browser regression fixture that referenced a callback-local `data` variable from a different evaluation scope has been corrected. This was an existing test fixture error surfaced during the migration work, not a production disaster-processing change.


## Historical location leadership

Location queries now expose `getLeaderAtYear(placeId, year)` and `getLeaderHistoryAtYear(placeId, year)`. They resolve leadership from dated `place.leaderAssignments`, not the current `place.leaderId` pointer or mutable active flag. The current leader is the latest assignment whose interval includes the requested year. The history query includes all assignments that began by that year, including former leaders, and excludes future assignments. Future end dates are hidden in the projection. The Location Leadership tab now uses these APIs, so a death that clears the current pointer does not erase the leader from an earlier selected year. Canonical assignments and pointers are not changed by the queries.

Rank eligibility still depends on current rank data; a fully historical eligibility check requires dated rank history and remains outside this slice.


## Historical employment presentation

The Character Skills Employment section now presents character-owned employment records against the selected world year. Records beginning after the selected year are omitted. Records ending after the selected year are shown as active with their future end date hidden, while the canonical end date remains intact. Former employment remains visible. The End action is suppressed for records with a future canonical end date, preventing an earlier snapshot from accidentally attempting to terminate an already-ended record. This does not yet migrate payroll, salary accrual or employment-derived finance; those remain separate reconciliation tasks.


## Historical rivalry and enmity projections

`RivalryQueries.getRivalriesAtYear`, `getEnmitiesAtYear` and `getConflictsAtYear` now provide conflict projections for an explicit snapshot year. Conflicts beginning after the selected year are omitted. A conflict with a later end year is represented as ongoing and its future end date is hidden; once the selected year reaches/passes the end year, its recorded terminal status is shown. These projections do not mutate canonical relationship records. This is query infrastructure only; consumers and the death cascade still require migration.


## Historical Character Overview consumer

The Character Overview view model accepts an explicit snapshot year, and the tab passes the selected world year. Its relationship collection uses `RelationshipQueries.getForCharacterAtYear` when available, rather than the present-day relationship list. Counterpart visibility and age are resolved through `CharacterQueries.getCharacterAtYear` when available. Relationship status is derived from the dated end year, preserving an ongoing status before a later termination and showing the terminal status once the selected year reaches it. The canonical relationship and character records are not changed. Family links and other Character tabs remain separate migration work.


## Historical apprenticeship query and UI migration

`ApprenticeshipQueries.getAllApprenticeshipsAtYear(year)` now projects apprenticeship records into an explicit selected year. Future starts are excluded; relationships with a later end year are shown as ongoing with the future end date hidden; relationships whose end year has been reached are shown with their recorded terminal status. Former apprenticeships remain visible in historical lists. The query accepts only integer years and does not mutate canonical relationship records. Duration is calculated against the selected year.

The Education Apprenticeship tab now requests this historical projection using the selected world year. Where `CharacterQueries.getCharacterAtYear` is available, participant visibility and ages are resolved against that same year. This does not yet make profession skill levels historical: the projection still reads the current canonical profession record. Progression/completion commands and apprenticeship death consequences remain separate lifecycle work and must not be disabled as part of this read-model migration.


## Dated profession skill history

Profession records now carry an optional `skillHistory` array of dated skill-level events. New professions receive an initial event at their declared `startYear`, or at the selected world year when no start year is supplied. Every later skill-level change through `CharacterCommands.updateProfession` appends an event for the selected world year. This covers both administrative skill edits and domain progression routed through the profession writer, including apprenticeship skill progression. Same-year changes retain sequence order, with the last event determining that year's resulting level.

`CharacterCommands.getProfessionAtYear(characterId, professionId, year)` returns a defensive projection. It excludes professions whose dated start is in the future, selects the last skill event at or before the requested year, and does not mutate canonical records. The Character Skills profession section now uses the selected year and is read-only when viewing a historical year.

**Legacy-data boundary:** Existing profession records without skill history are not assigned invented historical levels. Their current level remains available in the current year, but earlier years are marked unknown until an actual dated event exists. The first subsequent skill change records the pre-change value as a baseline in that year and then records the new value. No bulk backfill is performed.

This is deliberately a partial profession snapshot. Profession removal, specializations, primary-profession selection, literacy, traits and other character skill-panel fields are not yet fully historical. Apprenticeship completion side effects and remaining professional relationship consumers also require separate migration before death integration can safely change.


### Explicit-year apprenticeship progression

RoleCommands.recordCharacterSkillProgress now accepts an optional `{ effectiveYear }` argument and passes it through to CharacterCommands.updateProfession. Apprenticeship creation/backfill dates profession skill increases to the apprenticeship start year; manual progress and teaching use the selected current year; annual apprenticeship advancement uses the year supplied to the annual advancement operation. Compensating skill restores use the same effective year as the write they reverse, so a failed historical operation does not leave its rollback event dated in an unrelated selected year.

Added regression coverage for historical skill-event selection, same-year sequence ordering, future profession exclusion, invalid years and legacy records whose earlier skill levels are unknown.


## Historical family relationship query slice (2026-12-30)

`FamilyQueries` now exposes explicit-year projections for parent-child edges, parent and child IDs, sibling classification, biological grandparents/grandchildren, and selected-year biological kinship classification/cousin/aunt/uncle/niece/nephew lookup. These reads use inclusive end-year intervals, exclude edges that start after the selected year or ended before it, and treat undated legacy edges as visible because their effective dates cannot be reconstructed safely. Projections derive an active status for the requested year and hide future end years without mutating canonical family edges. Invalid years return empty collections or a null kinship result. This is a query foundation only: Character Family and Overview consumers have not yet been migrated, adoption/foster/guardianship metadata has its own lifecycle and remains outside this slice, and historical orphan status still needs an explicit-year implementation.


`ChildrenQueries` now also exposes explicit-year adoption metadata projections for both child and adopter lookups, including active-only variants. The projection uses the adoption start year and inclusive `endYear`, derives historical activity independently of the current `status`, and hides future end dates. Legacy ended records without an end year are returned with `historicalStatusUnknown=true` and status `unknown`, never guessed active or ended for a particular year. This query slice does not yet migrate the Character Family UI or all adoption consumers.


### Character Family and Overview consumer migration

`CharacterViewModels.buildFamilyModel(characterId, snapshotYear)` now accepts an explicit selected year and uses historical character projections, dated family edges, dated adoption metadata, historical sibling/ancestor queries and historical orphan status. Parent, child, sibling, grandchild, adoptive-parent, foster and guardian rows are enriched with the counterpart's existence, mortality and age in the selected year. The partner-for-baby summary uses the selected-year romantic relationship projection. Character Overview now builds its family sections from this selected-year family model and uses the explicit-year kinship APIs for grandparents, aunts/uncles, cousins and nieces/nephews. The Character Family tab passes the selected world year, shows a historical-snapshot notice and disables all family mutation actions while a historical year is selected. Canonical family edges and adoption records remain unchanged by these reads.

Known limits in this slice: rank labels still come from current rank data; surrogacy source records do not yet have a complete explicit-year query API (children are still filtered by whether the character existed in the snapshot); historical family links with undated legacy records remain visible where the model cannot safely infer dates; adoption records ended without an endYear are marked unknown and are not treated as active. Historical orphan status uses the dated parent edges and each parent's selected-year life state.


### Historical household membership projection

`HouseholdQueries.getHouseholdMembersAtYear(householdId, referenceYear)` reconstructs membership from each character's dated `householdHistory`, rather than relying only on the household's current `members` array. Membership is visible from its joined year through its recorded left year (inclusive), and later departures do not erase earlier membership. Current member rows remain a fallback for legacy records that have no matching character history; a character with dated history for the household is not reintroduced from the current array when their recorded interval excludes the selected year. Character existence, mortality and age are projected at the requested year through `CharacterQueries.getCharacterAtYear` where available. `getHouseholdMembers(householdId, {referenceYear})` now delegates to this historical projection. The projection is read-only and has regression coverage for former, current, future and legacy memberships. Headship and role histories are only as precise as the fields preserved in character householdHistory; historical department and assignment data require their own temporal audit.


### Historical residence projection

`ResidenceSystem.getResidenceAtYear` and `getAllResidencesAtYear` now resolve whether a residence existed by its built year, whether it had been demolished by the selected year, its effective owner from dated ownership history, its effective renter from dated rental history, and occupancy records active in that year. Current owner/renter values with no usable historical date are not allowed to leak into earlier snapshots; the projection exposes `historicalOwnerUnknown` / `historicalRentalUnknown` where the legacy record cannot be dated. `getOccupantsAtResidence` already provides dated occupancy intervals and is used by the new projection. The Household Overview now requests year-specific household members, head and status, and uses the year-specific residence projection for principal and physical residence display. `getHouseholdSnapshot` now uses reconstructed membership history and resolves the household name before its first recorded rename. Household wealth snapshots remain a separate financial-history gap; the current wealth field is not a complete year-indexed ledger.


Household membership uses a different boundary from family and relationship intervals: `leftYear` is the year the member left, so the member is excluded from that selected year onward (`leftYear <= referenceYear`). This matches the existing household snapshot semantics and the year recorded by removal/transfer commands. A legacy residence marked demolished without `demolishedYear` is retained only with `historicalDemolitionUnknown=true` and an `unknown` status; its demolition is not silently assigned to an invented year.


### Historical household consumer migration

The Household Members tab now requests membership, headship and status for the selected world year. Its former-member list is restricted to departures that have occurred by that year, and former-member character existence, age and mortality are projected to the same year through `CharacterQueries.getCharacterAtYear` when available. This prevents a later departure or death from appearing prematurely in an earlier household snapshot. Household Overview resolves its displayed name through `HouseholdQueries.getHouseholdSnapshot`, avoiding leakage of the present-day name into years before a recorded rename. Added source-contract regression tests for both consumers.

This does not establish a complete historical household model. Headship and role changes are limited by the events preserved in `character.householdHistory`, department membership is still current-state data, principal-residence association is not yet fully projected from household history, and household wealth remains an incomplete financial snapshot. Other household tabs and residence unit-level consumers still require migration.


### Historical household headship

Household headship is now recorded independently from the mutable `members[].isHead` flags. `HouseholdCommands` appends effective-year events to `household.headHistory` when a head is appointed, cleared, changed through member editing, automatically assigned, or replaced after a recorded member removal. The first event seeds the previously active head from the pre-change member record, using `headSince` or `joinedYear` as the best available baseline. Same-year changes are ordered by sequence. `HouseholdQueries.getHouseholdMembersAtYear` applies the latest event at or before the selected year and uses legacy member flags only when no head history exists. Regression coverage checks succession boundaries, cleared headship and non-mutation of current member flags.

Headship history does not solve all household personnel history. Existing role updates overwrite the open `character.householdHistory` entry, department IDs can change on current member records without a complete dated assignment history, and department heads/positions/assignments require their own interval projections. Legacy headship before the first recoverable `headSince` or `joinedYear` remains limited by source data.


Former household membership is resolved separately by `getFormerHouseholdMembersAtYear`. It considers all dated membership intervals for each character, excludes people active in the selected year, and selects the latest departure at or before that year. This correctly represents a character who left and later rejoined: former during the gap, active again from the rejoin year. The Household Members tab uses this explicit-year projection instead of filtering the current former-member list, whose present-day active-member exclusion would otherwise erase earlier former periods.


### Historical household member details

The open character `householdHistory` entry now supports dated `roleHistory`, `typeHistory` and `departmentHistory` event arrays. `HouseholdCommands.updateMember` records changes at the effective year, and `HouseholdQueries.getHouseholdMembersAtYear` resolves each field from the latest event at or before the selected year. Same-year updates are sequence ordered. Backdated edits do not replace a later known event in the mutable current member record. For legacy entries with no dated detail history, the first trustworthy update is recorded at its effective year; earlier values are returned as unknown rather than assuming today's value was always true. Regression coverage checks role, type and department boundaries.

Department definitions, department heads, positions and assignments remain separate current-state structures and are not made historical by this member-detail event history. Those structures need their own effective-year lifecycle before the Departments tab can claim a complete historical projection.


The Household Departments tab now groups staff using `getHouseholdMembersAtYear`, so staff membership and dated department IDs follow the selected year. Department definitions, department heads, position records and assignment intervals are still read from current-state structures; the tab is therefore only partially historical until those structures receive effective-year histories and query projections.


The headship event writer is also called by transfer-out succession, transfer-in appointment, household integrity repair, death succession/clearance and hard-delete cleanup. This closes the other mutation paths that previously changed `members[].isHead` without adding a dated headship event. Silent correction paths that intentionally do not record a real membership event remain silent; ordinary recorded transfers/removals and lifecycle events now contribute to the historical projection.


Dated headship changes also update the role history of members who remain in the household: the appointed head receives a `Head of Household` role event and the former head receives a `Family Member` role event at the same effective year. Departed heads are not reopened in the character membership index; their final role at departure remains attached to the completed membership interval.


### Household balance ledgers

The household economy now maintains separate dated ledgers for wealth, debt, food, livestock and goods. Each ledger has an opening balance at the start of its first tracked year and ordered events with stable IDs, effective years, signed deltas and sequence numbers. Snapshot queries add events through the requested year. A newly entered event dated before the opening baseline adjusts that opening balance and is marked as already incorporated, preventing double counting in later snapshots. The baseline year does not move backwards, and snapshots before it remain explicitly unknown because the application cannot infer missing opening wealth from a mutable current balance.

Wealth events are written for manual wealth changes, salary receipts, tuition, school profit, economic events, annual economy entries, emergency food costs, trade and bankruptcy. Debt and resource ledgers cover direct debt/resource changes, trade, annual food consumption and bankruptcy debt clearance. The getHouseholdWealthAtYear, getHouseholdDebtAtYear and getHouseholdResourceAtYear APIs return explicit-year projections without mutating canonical balances.

The Household Economy tab now displays dated household cash, debt and resource values. It does not silently substitute current balances where a dated baseline is missing. Its consolidated net-worth panel is withheld because WealthSystem still reads mutable household cash/debt and current asset, residence and enterprise values despite accepting a reference year. Personal balances, assets, property ownership and enterprise equity are not yet a historically complete net-worth projection.

This is a ledger foundation, not a complete finance migration. Direct writes outside HouseholdEconomy, recurring payment settlement, rent and enterprise cashflow, and legacy transactions predating a ledger baseline remain to be audited and migrated. Existing capped economy.transactions remain a display/audit log; the new balance ledgers are separate and uncapped.


Recurring and manual cross-domain transfers now participate in the household wealth ledger. When a household is the payer, the transaction records a negative event; when a household is the recipient, it records a positive event. These ledger writes occur inside the same CrossDomainTransaction participant as the balance changes. A failed transfer or failed persistence restores the original household economy object and balances. Reversals preserve the original transfer and append an opposite signed event using the reversal's own effective year; they do not erase or rewrite the original historical payment. Character cash and personal bank-account balances are not household cash and therefore do not enter this ledger.


### Household cashflow and historical service wages

HouseholdQueries now exposes getCharacterHouseholdAtYear(characterId, year), which reconstructs membership from dated household history and returns the household snapshot for that year. Household annual staff wage calculation now reads all service relationships and applies their start/end interval, including contracts that have since ended. It resolves the employer's household at the requested year rather than using only the employer's current household.

The Household Economy tab deliberately suppresses annual income and expense totals as historical facts for now. The calculation still includes year-agnostic standing income sources, current enterprise annual profit/loss and current debt interest. These values cannot safely be shown as a historical annual cashflow total. The old calculation remains available only as an estimate for the legacy process-year action preview. The tab also hides current enterprise valuations and future closure snapshots when viewing earlier years.


### Settlement treasury and debt

SettlementFinancialHistory now stores dated wealth and debt deltas together in a settlement-level financial ledger. The opening balances are recorded at the start of the first tracked year. Later events are sequence ordered; backdated events adjust the opening balances once and are marked as incorporated. Snapshots before the baseline remain unknown. The ledger records manual treasury adjustments, borrowing, repayment, debt-only corrections and annual debt interest. SettlementQueries exposes getFinancialSnapshotAtYear, and the settlement summary view model plus debt-ratio query use that projection instead of current mutable balances.

The settlement ledger does not yet seed historical baselines from legacy annualHistory, because annualHistory only records interest transitions and cannot prove that all manual treasury/debt changes are represented. Existing settlements therefore remain unknown before a baseline is explicitly established. The Settlement Economy screen now offers this explicit baseline action. Tax/industry income, spending, enterprise valuation and ownership, and other fiscal structures remain current-state inputs and are not represented as historical net worth or cashflow.


### Explicit baseline establishment for existing records

Both household and settlement economy screens now offer an explicit baseline-establishment action when no dated balance baseline exists. The user confirms that the current canonical balances should be treated as opening balances at the start of the selected year. This is intentionally not automatic: copying current balances into an arbitrary historical year would silently fabricate history. Baseline setup refuses to overwrite an existing baseline or non-empty ledger. After establishment, later dated events and reversals can reconstruct snapshots from that year onward; earlier years remain unknown unless further source records are added.


### Remaining financial replay requirement

The household and settlement ledgers are dated balance histories, but replay coverage is not yet uniform. Settlement snapshot replay now recalculates capped debt repayments from the debt available at the repayment's effective year, applies debt corrections with the zero-debt floor, and recalculates later interest using the rate captured by each interest event. The debt command records the requested repayment amount, requested correction and effective interest rate so these outcomes can be replayed rather than frozen as deltas. Regression coverage verifies that an earlier debt correction changes a later capped repayment and the subsequent interest result. Legacy settlement events without replay inputs retain their recorded deltas. Household debt and resource changes now store their requested deltas and replay zero-floor clamping against the balance produced by earlier dated events. Regression coverage verifies that backdated debt/resource increases change the result of later capped decreases. After a dated debt/resource edit, canonical debt and resource balances are reconciled from their ledgers through the currently selected world year, but only where an explicit baseline makes the result known; future-dated edits do not alter the current selected-year balance. Household trade entries now carry a shared trade operation ID on both household records and their wealth/resource ledger events, together with counterparty and side metadata. The replay policy deliberately retains each recorded signed transfer delta rather than applying independent zero-floor clamps: the source debit and target credit are paired exact opposites, so replay conserves the transferred quantity even when backdated changes alter either household's opening balance. Regression coverage checks the shared operation identity and zero-sum transfer. The two household records are still persisted as separate participants with compensating rollback on failure; this is not yet a single atomic cross-household storage commit. Stable replacement of derived outcomes and broader canonical-balance reconciliation remain open.
