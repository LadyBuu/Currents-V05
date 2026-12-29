# World Patch Manager

World Patch Manager lives in Data Manager and applies a small patch to a user-selected world export entirely in the browser. The original file is not modified and neither the world nor patch is uploaded by this feature.

## User workflow

1. Export the world JSON from Currents.
2. Upload that original export in Data Manager → World Patch.
3. Paste a patch or upload a patch JSON file.
4. Review the affected records and collection counts.
5. Apply and download the patched JSON.
6. Import the resulting JSON into Currents.

The patch can be supplied as pasted text or as a `.json` file.

## Patch format, version 1

A patch is a JSON object with `format: "currents-patch"`, `version: 1`, and a non-empty `operations` array. Operations address records by collection name and stable record ID, never by array index.

### Update

```json
{
  "type": "update",
  "collection": "characters",
  "id": "character-123",
  "expected": { "residenceId": "location-old" },
  "changes": { "residenceId": "location-new" }
}
```

The optional `expected` object is a concurrency guard. Every listed field must match the original record before any changes are applied. Record IDs cannot be changed.

### Insert

```json
{
  "type": "insert",
  "collection": "characters",
  "record": { "id": "character-new", "name": "New Character" }
}
```

The target collection must already exist as an array, and the ID must be unique within that collection.

### Delete

```json
{
  "type": "delete",
  "collection": "characters",
  "id": "character-123",
  "confirm": true
}
```

Deletion requires the explicit `confirm: true` flag.

## Safety behaviour

- The original world export must have a top-level `data` object.
- Existing array collections are checked for duplicate non-empty IDs before patching.
- Each operation must target an existing array collection.
- Updates and deletes must resolve to exactly one record by ID.
- Expected-old-value mismatches stop the entire patch.
- Duplicate inserted IDs and duplicate IDs after patching are rejected.
- The patch is applied to a deep copy; the selected original remains untouched.
- The review reports every operation and before/after counts for all array collections.
- Unmodified fields and collections are preserved.
- Output is generated only after the entire patch validates.

Reference existence is not inferred generically because Currents collections have different reference schemas. Patches that change relationship, household, location, or other foreign-key fields should include the relevant reference updates together; domain-specific reference validation can be added as a later layer.