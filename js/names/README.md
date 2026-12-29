# Name subsystem

The Name subsystem manages culture-specific given-name and surname pools, culture surname rules, character surname history, and surname decisions made during birth or marriage.

## Architecture

| File | Responsibility |
|---|---|
| `name-queries.js` | Read-only name-list, culture resolution, ancestor-name, and surname-history queries. Returns defensive copies. |
| `name-rules.js` | Pure surname-rule validation, newborn surname decisions, marriage surname calculations, presets, and descriptions. |
| `names-state.js` | Cache and event boundary for name lists and character surname history. |
| `name-commands.js` | Mutation boundary for name lists, culture rules, surname history, and deleted-culture cleanup. |
| `name-system.js` | Compatibility facade for older character workflows. New code should use `NameQueries`, `NameRules`, and `NameCommands`. |
| `../core/names.js` | Older shared helpers for dynasty, place, regnal, and epithet generation. Its country-keyed character-name functions are legacy and are superseded by the culture-keyed name subsystem on Character Manager and Culture Manager pages. |
| `modals-name.js` | Culture-based name generator and character surname-history modal. |
| `../tabs/culture-names-tab.js` | Inline editor for a culture's name pools and surname rules. |

## Data model

The canonical key is the **culture ID** in `masterData.data.nameLists`. Older saves may still contain country/location-keyed entries. `NameQueries` resolves a legacy location key through `CultureQueries.getPrimaryCultureForLocation`, so callers still receive a culture-keyed result. The Culture Names editor migrates an unambiguous legacy entry to the culture ID before creating an empty list.

```js
masterData.data.nameLists = {
  "<cultureId>": {
    male: ["Given name"],
    female: ["Given name"],
    surnames: ["Family name"],
    rules: null
  }
};
```

A configured `rules` object has a `type` and the matching rule payload:

- `family`: source (`father`, `mother`, or `both`), count, and position.
- `patronymic`: source parent and gender-specific prefixes/suffixes.
- `chain`: ordered ancestor slots and name source.
- `random`: selects from the culture's surname pool.

Use `NameRules.validateRules(rules)` before manually inserting or changing a rules object. The validator is authoritative; do not infer valid fields from this abbreviated list.

Character surname facts are stored on character records: `birthSurname`, `surnameHistory`, `surnameRules`, `surnameSource`, and the current `surname`. The exact history entry shape is maintained by `NameCommands`; use its commands rather than editing history entries by hand.

## Public APIs

### Reads

- `NameQueries.getNameLists()`
- `NameQueries.getNameList(cultureId)`
- `NameQueries.getCultureIdsWithNameLists()`
- `NameQueries.getRandomName(cultureId, gender)`
- `NameQueries.getRandomSurname(cultureId)`
- `NameQueries.getCultureSurnameRules(cultureId)`
- `NameQueries.getCharacterCultureId(characterId)`
- `NameQueries.getCharacterDisplayName(characterId)`
- `NameQueries.getSurnameHistory(characterId)`
- `NameQueries.getBirthSurname(characterId)`
- `NameQueries.getCurrentSurname(characterId)`
- `NameQueries.getSurnameChanges(characterId)`
- `NameQueries.getAncestorData(characterId, ...)` and `getAncestorNames(...)`

Name-list queries return defensive copies. Mutating a returned object does not mutate canonical data.

### Writes

- `NameCommands.addNameToList(cultureId, type, name)`
- `NameCommands.removeNameFromList(cultureId, type, name)`
- `NameCommands.setCultureSurnameRules(cultureId, rules)`
- `NameCommands.clearCultureSurnameRules(cultureId)`
- `NameCommands.recordBirthSurname(characterId, surname, options)`
- `NameCommands.recordSurnameChange(characterId, surname, year, reason, options)`
- `NameCommands.applyMarriageSurnames(characterAId, characterBId, ruleId, year, options)`
- `NameCommands.revertLastSurnameChange(characterId)`
- `NameCommands.clearSurnameHistory(characterId)`
- `NameCommands.reconcileDeletedCultures(cultureIds)`
- `NameCommands.persist()`

Commands validate inputs, mutate canonical state, invalidate/publish through `NamesState`, and return a result object with `success`. The caller is responsible for calling `NameCommands.persist()` after successful mutations. A failed save means the change may remain in memory; report that state rather than claiming the change was saved.

`clearCultureSurnameRules` is the supported way to remove rules. Do not call `setCultureSurnameRules(cultureId, null)`; null is the distinct “no configured rules” state and is handled by the clear command.

## UI behaviour

### Culture editor

The Names tab edits three pools (male given names, female given names, surnames) and the culture's surname rules. It supports:

- Bulk replacement using one name per line.
- Individual add and remove.
- Rule-type selection and type-specific fields.
- Validation before rule saves.
- Immediate persistence after each successful edit.

Name-list/rule writes are independent of the culture editor's composite Save/Cancel operation. Closing or cancelling the culture editor does not roll them back.

A name list is initialised to empty arrays and `rules: null` when a newly created culture first opens its Names tab. Existing lists are never overwritten by that initialisation.

### Character Manager random names

The Character Manager Identity tab uses the character's assigned/resolved
culture by default. Its optional birth-country mode resolves the primary
culture through the birthplace hierarchy. Both modes pass a culture ID to
`NameQueries`. Older country-keyed pools are resolved to their primary culture,
rather than treating the country ID as a culture ID.
The source checkbox is read at the moment the Random action is clicked and
its preference is persisted independently of the character's saved fields.

### Name generator and surname history

`openNameGeneratorModal({ cultureId, gender, onSelect })` chooses a culture and generates a name from that culture's pool. Its culture dropdown is intentional: it is not a character picker.

`openSurnameManagementModal(characterId, onChange)` is opened from an already-selected character context. It displays current/birth surname and dated surname changes, and supports reverting the last change or clearing history. It does not need a second character selector.

## Selectors and location hierarchy

This subsystem has no location-entry form and no standalone character-selection workflow:

- Name pools and surname rules belong to a culture, so the culture editor is keyed directly by `culture.id`.
- The generator selects a culture, not a character.
- Surname history receives the current character ID from its caller.
- A character's culture is resolved by `NameQueries.getCharacterCultureId`, which uses the character's explicit culture and the canonical culture/location query rules.

Therefore the common character selector and cascading location dropdown are not appropriate inside the culture Names tab. If a future screen asks the user to choose a character, it must use `window.openCharacterSelector(options)`. If a future screen asks the user to choose a place, it must use the shared hierarchical location picker, not a flat list of places.

## Load order

The Culture Manager loads the name subsystem after the culture query layer is available:

1. Culture queries and culture bootstrap.
2. `name-queries.js`
3. `name-rules.js`
4. `names-state.js`
5. `name-commands.js`
6. `name-system.js`
7. `modals-name.js`
8. Culture editor host and `culture-names-tab.js`.

Do not move `name-queries.js` before `CultureQueries`: character culture resolution depends on the culture query layer.

## Manual JSON editing and validation

1. Back up the current `masterData.data.nameLists` object before manual changes.
2. Use the exact culture ID from the culture record as the object key.
3. Keep all three pools as arrays of non-empty strings. Remove accidental blank entries and duplicates.
4. Keep `rules` as either `null` or a valid rule object.
5. Check every key against an existing culture. Deleted cultures should be cleaned through `NameCommands.reconcileDeletedCultures`, not by leaving orphaned keys.
6. Reload the app and verify generation for both genders and the surname pool.
7. For rule changes, run `NameRules.validateRules(rules)` and require `valid === true`.

Example browser-console check:

```js
var list = NameQueries.getNameList("<cultureId>");
console.log(list);
console.log(NameRules.validateRules(list && list.rules));
console.log(NamesState.validateIntegrity());
```

A `null` rules value is valid and means no custom surname rule is configured; do not pass it to `validateRules` as though it were a configured rule.

## Important boundaries

- Do not create new country/location-keyed entries in `nameLists`. Legacy location-keyed entries are read through the culture resolver and migrated only when one location entry maps unambiguously to one culture.
- Do not derive a character's culture from an arbitrary place name or a manually flattened location string.
- Do not write name-list or surname-history data directly from UI code. Use `NameCommands`.
- Do not mutate objects returned by `NameQueries`; they are snapshots.
- Do not silently convert missing culture data into a random name from another culture.
- Legacy functions whose names contain “Country” are compatibility aliases only. New code must use culture-named APIs. Legacy location-keyed data is a compatibility-read concern, not a supported write format.


### Newborn surname selection

The Names tab's **Surname Rules** card is the newborn surname policy editor. For the **Family surname (inherited)** rule, choose Father, Mother or Both parents. The rule is applied to both available parents, so a rule stored on the mother's culture can deliberately select the father's surname. When no rule is configured, newborns inherit the mother's existing surname, falling back to the father's. Newborn generation does not randomly take a surname from the culture pool unless the culture's rule type is explicitly set to Random surname from pool.