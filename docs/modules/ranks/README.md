# Ranks module

The ranks module owns the rank catalogue, rank inheritance rules, character rank assignment policy, numbering, integrity checks, and the Rank Manager UI integration.

## Files and responsibilities

| File | Responsibility |
|---|---|
| `rank-constants.js` | Rank levels, symbols, defaults, inheritance-source and numbering enums. Validates the constants at load time. |
| `rank-rules.js` | Pure validation and policy: defaults, rank validation, assignment/deprecation eligibility, numbering group classification and number formatting. |
| `rank-state.js` | Canonical in-memory rank catalogue and inheritance-rule state, indexes, hydration, mutation primitives and integrity validation. |
| `rank-queries.js` | Read-only rank, holder, assignment, inheritance-source and surname-rule queries. |
| `rank-assignment.js` | Number calculation, holder-group resolution, renumbering and surname generation. |
| `rank-commands.js` | The write boundary for rank CRUD, assignments, inheritance rules, bulk operations and persistence. |
| `rank-issues.js` | Detects inheritance, gender, numbering, deprecation and broken-rule issues; applies selected fixes and handles lifecycle cleanup. |
| `rank-ui-list.js` | Rank list and rank selector UI helpers. |
| `modals-rank.js` | Create/edit/details/assignment modals. Character assignment selection delegates to the shared Character Selector. |
| `rank-bootstrap.js` | Verifies dependencies, hydrates state, runs integrity checks and exposes the `window.Rank` facade. |
| `../tabs/rank-manager-tab.js` | Rank Manager tab in Data Manager, including issue detection and batch fixes. |

`rank-docs.txt` is an older dependency note. This README is the current module guide; use the actual `js/ranks/` paths listed above.

## Ownership boundaries

- Rank catalogue and inheritance rules are owned by `RankState`.
- Character rank assignments are stored on each character and written only through `CharacterCommands`, called by `RankCommands`.
- Rank policy belongs to `RankRules`.
- Number arithmetic belongs to `RankAssignment`.
- Family and romance relationships are read through `FamilyQueries` and `RomanceQueries`; the rank module does not own those records.
- Settlement rank references are external foreign keys. Rank deletion is blocked while a settlement uses the rank, including force deletion.
- Persistence is owned by `RankCommands.persist()`. Do not call `saveMasterData()` directly from rank UI code.

## Data model

The canonical catalogue is stored in:

- `masterData.data.ranks`: array of rank records.
- `masterData.data.rankInheritanceRules`: object keyed by parent rank ID, each value an ordered array of inheritance-rule records.
- `character.rankAssignments`: array on each character record. The character subsystem owns this data.

A typical rank record (illustrative; optional values can be omitted and defaults are applied):

```json
{
  "id": "rank_example",
  "name": "Duke",
  "priority": 3,
  "symbol": "♜",
  "genderRestriction": "either",
  "parentRankId": null,
  "numbered": true,
  "numberingType": "roman",
  "numberingGroup": "global",
  "numberingPrefix": "",
  "numberingSuffix": "",
  "inheritanceSource": "none",
  "sourceRankId": null,
  "locationTypeId": null,
  "deprecateOnDeath": false,
  "allowsMultipleSpouses": false,
  "customSurnameRule": false,
  "surnameConnector": "of",
  "surnamePrefix": "",
  "surnameSuffix": "",
  "createdAt": 0,
  "updatedAt": 0
}
```

A character's assignment is stored on the character, not in a separate rank-owned assignment collection. A typical assignment contains the rank reference and assignment metadata, for example:

```json
{
  "rankId": "rank_example",
  "customTitle": null,
  "address": null,
  "number": {
    "rawNumber": 1,
    "display": "I",
    "type": "roman",
    "groupId": null
  },
  "assignedYear": 120,
  "notes": "",
  "inheritedFrom": null,
  "isDeprecated": false
}
```

Treat these as shape examples, not records to paste verbatim. Keep IDs unique and make sure every referenced rank ID exists.

## Rank fields and rules

- `priority` is an integer from 1 to 10 and maps to the level catalogue in `RANK_LEVELS`.
- `symbol` must be one of `AVAILABLE_SYMBOLS`. Emoji code points and emoji-joining sequences are deliberately rejected.
- `genderRestriction` is `either`, `male` or `female`.
- `parentRankId` references another rank or is null. A rank cannot parent itself.
- `numbered` controls whether assignments receive a number. When false, the numbering group is normalised to `global`.
- `numberingType` is `ordinal`, `roman` or `reign`.
- `numberingGroup` is `global`, `parent`, `spouse` or `source`. Non-global groups depend on a resolvable inheritance source.
- `inheritanceSource` is `none`, `parent` or `spouse`; `sourceRankId` identifies the triggering rank when inheritance is configured. A missing source resets the source to `none`; the normaliser does not guess the intended source.
- `deprecateOnDeath` controls whether an assignment is deprecated when its holder dies. It does not erase the historical assignment.
- `allowsMultipleSpouses` affects spouse-related rank policy.
- `customSurnameRule` enables the connector/prefix/suffix rule. The location name is supplied by the caller; the rank module has no standalone location picker.
- `locationTypeId` is a rank metadata reference. The current rank create/edit UI does not expose a location picker for it.

## Character and location selectors

Rank assignment now uses `window.openCharacterSelector()` for both single and bulk assignment flows. Bulk assignment builds the eligible ID set from the selected rank's gender restriction and existing active assignments, then lets the shared selector handle character browsing and filtering. Additional people are added one at a time; selected people can be removed before confirming.

The shared selector is loaded by the main Data Manager before `modals-rank.js`. Do not reintroduce a rank-specific HTML character list or duplicate selector filters.

There is no rank-owned location-entry control to convert to the cascading location hierarchy. Rank creation/editing stores `locationTypeId` as metadata, and surname generation receives a location name from its caller. If a future rank screen adds a real location selection, it must use the shared cascading parent-to-child location dropdown and store the deepest selected location ID.

## Public APIs

Use the `window.Rank` facade after bootstrap where practical:

- `Rank.init()`, `Rank.verify()`, `Rank.reinit()`
- `Rank.State.getAllRanks()`, `getRank(id)`, `getRankHierarchy()`, `validateIntegrity()`
- `Rank.Queries.getRankSummary(id)`, `getCharactersWithRank(id)`, `getRankHolderStats(id)`, `getRankAssignmentsForCharacter(characterId)`, `getActiveRankAssignment(characterId)`, `getInheritanceSource(characterId, rankId)`
- `Rank.Commands.createRank(data)`, `updateRank(id, patch)`, `deleteRank(id, options)`
- `Rank.Commands.assignRankToCharacter(characterId, rankId, options)`, `deprecateRankAssignment(characterId, rankId)`, `removeRankAssignment(characterId, rankId)`, `setActiveRank(characterId, rankId)`, `clearActiveRank(characterId)`
- `Rank.Commands.bulkAssignRank(characterIds, rankId, options)`, `bulkDeprecateRank(characterIds, rankId)`
- `Rank.Commands.addInheritanceRule(parentRankId, rule)`, `removeInheritanceRule(parentRankId, childRankId)`, `setInheritanceRules(parentRankId, rules)`
- `Rank.Commands.renumberRankHolders(rankId)`, `rebuildAllRankNumbering()`, `persist()`
- `Rank.Issues.checkAll()`, `applyFixes(selected, options)`, `processAnnualRank(year)`, `handleCharacterDeath(characterId, options)`, `removeAllReferencesTo(characterId)`

Commands mutate in-memory state and return `{ success: true, ... }` or `{ success: false, reason }`. Call `Rank.Commands.persist()` once after a successful single operation or once after a successful batch. Always inspect its result; it reports the underlying storage failure when available.

## Manual JSON editing

1. Back up the current export before editing.
2. Edit `masterData.data.ranks` for catalogue records and `masterData.data.rankInheritanceRules` for inheritance rules.
3. Edit assignments inside the relevant character's `rankAssignments` array. Do not create a top-level rank-assignment array.
4. Keep every rank ID unique. Check every `parentRankId`, `sourceRankId`, inheritance-rule child rank ID and character assignment `rankId` against `ranks[].id`.
5. Use valid enum values exactly as listed above. Use `null` for absent references, not an empty object or invented ID.
6. Keep inheritance source and source rank coherent. A rank configured with `inheritanceSource: "parent"` or `"spouse"` needs a valid `sourceRankId`.
7. Keep assignment years as valid world years. Number records must be positive integers where manually supplied.
8. Import the edited data and run:

```js
Rank.State.validateIntegrity();
Rank.Issues.checkAll();
```

The first checks catalogue structure and references. The second reports cross-record issues such as inheritance, gender and numbering inconsistencies. Resolve issues through the provided commands/UI rather than silently deleting historical assignment records.

## Load order

The rank chain must load in dependency order:

1. `rank-constants.js`
2. `rank-rules.js`
3. `rank-state.js`
4. `rank-queries.js`
5. `rank-assignment.js`
6. `rank-commands.js`
7. `rank-issues.js`
8. `rank-ui-list.js`
9. `modals-rank.js`
10. `rank-bootstrap.js`

The main Data Manager also loads the shared character selector and its dependencies before `modals-rank.js), then loads `rank-manager-tab.js) after rank bootstrap. Bootstrap checks hard dependencies, hydrates from `masterData.data`, and logs integrity warnings without preventing the user from opening repair tooling.

## Validation and troubleshooting

- **Rank bootstrap reports a missing dependency:** check script order and the exact global/method named in the error. Do not suppress a required dependency guard.
- **A character is missing from assignment selection:** check deceased/deleted status, the rank's gender restriction, and whether the character already has a non-deprecated assignment for that rank.
- **A rank cannot be deleted:** check holders, child/source references, inheritance rules, settlement rank references and government references. Force deletion is not allowed to invalidate external settlement/government policy references.
- **Numbering looks wrong:** run `Rank.Assignment.renumberRankHolders(rankId)` through a command workflow, then persist once. Check whether the numbering group source can be resolved.
- **Inheritance does not resolve:** verify `inheritanceSource`, `sourceRankId`, parent records and (for spouse inheritance) that the romance query provider is loaded.
- **Save reports failure:** inspect the returned `reason`; `Rank.Commands.persist()` is the only supported persistence boundary.

## Maintenance rules

- Keep rank policy in `RankRules`, state mutation in `RankState`, domain writes in `RankCommands), and DOM work in UI/modal files.
- Do not write directly to `masterData.data.ranks` or character assignments from UI code.
- Do not call `saveMasterData()` from rank UI code.
- Preserve deprecated assignments for historical records unless the user explicitly requests a hard removal.
- Keep shared character and location selector conventions; do not build a parallel picker.
- Update this README whenever the data shape, public API, dependency chain or ownership boundaries change.


## Historical rank definitions

Rank catalogue records may carry a `definitionHistory` array. Each entry has:

- `effectiveYear`: the first world year in which the snapshot applies.
- `snapshot`: the rank definition fields as they stood from that year.

`RankCommands.createRank()` records the initial definition at the current world year. `RankCommands.updateRank(rankId, updates)` records the resulting definition at the current world year by default. Callers that are recording a known backdated change may pass `updates.effectiveYear`; it must be a valid world year and is removed from the stored rank fields after the history entry is written.

Use `RankQueries.getRankAtYear(rankId, year)` for historical labels and metadata. It returns the latest snapshot whose `effectiveYear` is not later than the requested year, or `null` when no dated definition is available. Do not fall back to `getRank()` for historical display.

Legacy ranks without `definitionHistory` are intentionally unknown for historical years before their first recorded definition. The system does not infer a baseline from `createdAt`, the current name, or the current symbol.
