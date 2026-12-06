# Data Wipe Reference Policy and Rollback Contract

**Last updated:** 2026-12-05  
**Implementation:** `js/diagnostics/data-wipe.js`  
**Tests:** `tests/data-wipe-rollback.test.js`  
**Work order:** [Repository Audit and Remediation Plan](repository-audit-action-plan.md)

## 1. Transaction boundary

Each wipe snapshots the complete `masterData.data` object before the first mutation. The snapshot is intentionally broader than the collections being deleted because reference cleanup traverses nested records throughout the world.

Rollback restores the existing root data object in place:
- keys added during the failed operation are removed;
- every original top-level collection/value is restored from the snapshot;
- accessor caches are invalidated after restoration;
- closure-backed state is restored from its own snapshot.

The whole-world snapshot is a deliberate memory/time cost. Wipes are infrequent destructive operations, and a complete rollback boundary is more important than saving a small amount of temporary memory.

## 2. Closure-backed state

The storage layer pulls `RelationshipState.snapshot()` into `masterData.data.relationships` during save. A character wipe therefore snapshots and clears RelationshipState as well as canonical data. If RelationshipState is present but does not expose both `snapshot()` and `replaceAll()`, the wipe is blocked before mutation.

Character wipes also snapshot and clear FamilyState when that module is present. Both state modules are restored on failure. A failed state restoration is treated as an incomplete in-memory rollback, and **no compensating save is attempted** from that partial state.

The Diagnostics page currently loads the storage layer without loading the domain state modules. The state handling is guarded for pages/builds where those modules are present.

## 3. Reference classification

The current implementation uses typed field-name classifiers to identify likely live references. This is a conservative compatibility layer, not a complete schema registry. It clears matching scalar references to `null` and removes matching IDs from matching reference arrays.

| Wipe scope | Scalar key pattern | Reference-array key pattern |
|---|---|---|
| Households | `household`, `householdId` | `households` (also ID-suffixed forms) |
| Characters | character/person/perpetrator/victim/killer/parent/child/master/apprentice/adoptee/adopter/pregnant/surrogate, optionally ending in `Id` | character(s), person(s), people, child(ren), parent(s), perpetrator(s), victim(s), master(s), apprentice(s), friend(s), and member(s), optionally followed by `Id` or `Ids` |
| Locations | place/location/parentPlace/settlementLocation, optionally ending in `Id` | place/places/location/locations followed by `Id` or `Ids` |
| Settlements | settlement, optionally ending in `Id` | settlement/settlements followed by `Id` or `Ids` |
| Governments | government/department/leader, optionally ending in `Id` | government/governments/department/departments followed by `Id` or `Ids` |
| Residences | residence/unit, optionally ending in `Id` | residence/residences/unit/units followed by `Id` or `Ids` |
| Roles | role, optionally ending in `Id` | role/roles followed by `Id` or `Ids` |
| Cultures | culture, optionally ending in `Id` | culture/cultures followed by `Id` or `Ids` |
| Religions | religion/worship, optionally ending in `Id` | religion/religions/worship/worships followed by `Id` or `Ids` |
| Ranks | rank, optionally ending in `Id` | rank/ranks and allowedRank, optionally followed by `Id` or `Ids` |
| Schools | school/institution, optionally ending in `Id` | school/schools/institution/institutions followed by `Id` or `Ids` |
| Industries | enterprise/industry, optionally ending in `Id` | enterprise/enterprises/industry/industries followed by `Id` or `Ids` |

Array patterns accept both singular and plural stems, for example `locationIds`, `settlementIds`, `departmentIds`, `unitIds`, `roleIds`, and `enterpriseIds`; the location classifier also recognises `parentPlaceIds` and `settlementLocationIds`, and the character classifier recognises `personIds`. The household classifier recognises the bare `households` array as well as ID-suffixed variants. Character references also include raw-ID `members` and `friends` arrays, including nested object entries; rank references include `allowedRankIds`. The school classifier deliberately excludes `subjectId`/`subjectIds`: educational subject definitions are reusable and are retained by a school wipe.

The patterns are applied recursively to live data containers. The post-wipe validator uses the same classifiers and fails the operation if any recognised live reference to a deleted ID remains. Regression coverage exercises a singular field name for every one of the twelve wipe scopes; this caught and corrected the earlier pluralisation bug in several array patterns.

### Historical containers

The recursive traversal deliberately skips containers whose keys identify history, timelines, events, crimes, vendettas, incidents, or snapshots. Their IDs and descriptive text are provenance. Deleting a current entity must not rewrite the historical record to pretend that the entity never existed.

Household wipe is a domain-specific exception: it explicitly clears character household history and closes residence-unit association history according to its existing household-wipe policy.

### Important limitations requiring further schema work

- Field-name matching can miss a genuine foreign key whose name does not match the patterns above.
- A generic key such as `parentId` may have different meanings in different domains. The current pattern cannot infer that meaning from the key alone.
- Object maps keyed by IDs (for example progress maps) need domain-specific handling; they are not treated as reference arrays.
- Some retained records may intentionally contain dangling IDs after the live record is deleted. Those are historical references and must be classified by the owning domain's integrity rules, not blindly nulled.

The source-backed persisted fields found in the Phase 1 state/command review now have explicit rules and representative regression fixtures. The classifier remains name/shape-based and is **not claimed to be an exhaustive foreign-key inventory** for every future or legacy field. The actual Diagnostics page and storage.js have passed Chromium/localStorage failure-injection tests against a representative populated-world fixture. Future persisted fields must be added to this policy and tests.

## 4. Persistence and failure reporting

A failed wipe restores canonical and closure-backed memory first. A compensating save is attempted only when every in-memory restore step succeeds.

The user-facing result distinguishes:
- complete in-memory restoration plus confirmed compensating save;
- complete in-memory restoration where durable restoration could not be confirmed;
- incomplete in-memory restoration, where no compensating save is attempted to avoid persisting a partial rollback.

The current-year setter uses the same explicit restoration-and-save-confirmation approach after a failed year change.

## 5. Verification evidence

The rollback test file covers:
- failure of the initial wipe save followed by successful compensation;
- failure of both the initial and compensating saves;
- restoration of nested cross-domain references;
- restoration of RelationshipState and FamilyState;
- refusal to compensate when closure-state restoration fails;
- current-year rollback;
- clearing recognised live references while retaining historical IDs.

GitHub Actions run [47570969718](https://github.com/LadyBuu/Currents-V05/actions/runs/47570969718) passed 31 Node regression tests and 2 Chromium browser tests. The browser suite exercised both the actual wipe script and the actual Diagnostics page with storage.js. It verified successful persistence after reload and injected QuotaExceededError failures during a representative character wipe, confirming in-memory rollback and preservation of the previously stored world. The fixture covered characters, households, Education, Industry, Culture, locations, settlements, and event provenance; no user world was used.


## 6. Cross-domain transaction boundary

The shared `CrossDomainTransaction` coordinator is also part of the destructive-operation safety boundary. Its persistence-failure path previously attempted a compensating save even if a participant rollback failed. That could durably write a partial rollback. The coordinator now attempts compensation only when all attempted participant rollbacks succeeded; otherwise it skips the save and returns `ROLLBACK_FAILED` with an explicit persistence-skipped reason.

The regression test is in `tests/cross-domain-transaction.test.js`. This policy is intentionally shared by hard character deletion, location deletion, Education lifecycle operations, and other transaction-backed workflows.

## 7. Automated verification

The repository now has a GitHub Actions workflow at `.github/workflows/regression-tests.yml`, running `node --test tests/*.test.js` on pushes and pull requests. The run for commit `d42e20fe6c34046d8b39eb8a77342c8fc1968598` passed. Browser storage failure injection and populated-world destructive-operation verification remain separate requirements.


## 8. Schema-backed references verified during Phase 1

Review of the persisted character, culture, household, education, and industry shapes found several references that a suffix-only classifier would miss. The current implementation now handles these explicitly:

- `culture.locations[]` and `religion.locations[]` contain place IDs; location wipes remove matching entries from bare association arrays.
- `culture.religions[]` contains religion IDs; religion wipes remove matching entries.
- `household.enterprises[]` contains enterprise IDs; industry wipes remove matching entries.
- `character.professions[]` contains structured profession records whose `id` is the role ID; role wipes remove matching records.
- `character.masterProfessionId` is treated as a role reference and nulled on role wipe.
- `character.education` is keyed by educational institution ID; school wipes remove matching keys while preserving unrelated education entries and reusable educational subject definitions.
- Settlement specialization role references and rank references in settlement data are covered by the typed scalar-key policy.

Regression tests now exercise these actual domain shapes, not just invented singular/plural key examples. The field inventory is materially improved, but still needs a complete source-wide review of all persisted record writers and representative populated-world fixtures before it can be called exhaustive.


## 9. Additional persisted-field findings — 2026-12-05

The follow-up source inventory added these explicit domain rules:

- **Location wipe:** `settlementData` is a live object map keyed by location ID, not an event archive. The map is cleared with the places. Historical crime, vendetta, disaster, event, and history containers remain untouched.
- **Culture wipe:** `nameLists` is keyed by culture ID and is culture-owned; the map is cleared with cultures.
- **Character wipe:** household `members`, active Education `students`/`teachers`/ `headmaster`, and Industry `workerList`/`workerWages` are live character associations and are cleared. Character-owned enterprise ownership is released and an `owner_changed` history entry is written. Graduate and headmaster-history records remain as historical records.
- Character-owned private educational institutions block a character wipe. The user must reassign or remove that ownership first; the wipe does not silently convert a private school to public ownership.
- **Role wipe:** structured `character.professions[]`, `masterProfessionId`, settlement specialization-role pointers, and Education `taughtRoles[]` are cleaned.
- **School wipe:** `character.education` is keyed by institution ID and is cleared; reusable educational subject definitions and subject-progress links are retained.
- **Industry wipe:** household `enterprises[]` associations are cleared.
- The character reference matcher deliberately does not treat generic `parentId`/`childId` as character pointers. `LocationState` uses `parentId` for place hierarchy; matching by that ambiguous name could corrupt location trees.

Character wipe is a full-world operation, so typed live character links are cleared even when their IDs were already stale or the character collection is empty. Other scopes clear references matching the IDs in the target collection and validate those references after mutation.

The current classifier remains name- and shape-based. This inventory covers the persisted cross-domain fields found in the reviewed state/command modules, but the documentation still requires ongoing updates when new persisted ID fields are introduced.


## Active Vendetta protection

CrimeState source confirms that unresolved Vendettas (active or escalated) remain indexed by both participating household IDs and are used to find an active feud between households. Those household IDs are live dependencies while the Vendetta is unresolved. A resolved Vendetta is historical provenance.

The Household wipe therefore blocks before mutation when an unresolved Vendetta references a household that would be deleted. It does not silently clear the household IDs or rewrite the Vendetta as resolved. Users must resolve or remove the Vendetta through the Crime workflow first. Resolved Vendetta household IDs and participant/death actor IDs remain intact as historical snapshots.
