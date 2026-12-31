# World Patch Manager

World Patch Manager lives in Data Manager and applies a small patch to a user-selected world export entirely in the browser. The original file is not modified and neither the world nor patch is uploaded by this feature.

## User workflow

1. Open Data Manager → World Patch.
2. Either choose **Use current browser world** to patch the world already loaded in Currents, or upload the exact original JSON export the patch was prepared against.
3. Paste a patch or upload a patch JSON file.
4. Review the affected records and collection counts.
5. For a browser-loaded world, choose **Apply patch to browser storage**. For an uploaded file, choose **Apply patch and export JSON**, then import the resulting file into Currents.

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

The optional `expected` object is a concurrency guard. Every listed field must exist on the original record and match it before any changes are applied. A missing field is not the same as `null`: patch generators must only list fields the source record has. The review reports every failing operation at once. A plain `update`/`insert`/`delete` aimed at an object collection is treated as its keyed form, using `id` or `key` as the object key. Record IDs cannot be changed.

### Keyed-object update

Some world data is stored as an object keyed by a stable identifier rather than an array. For example, `data.settlementData` is keyed by location ID. Version 1 supports explicit keyed-object operations for these collections:

```json
{
  "type": "update-keyed",
  "collection": "settlementData",
  "key": "location-vendas-novas",
  "expected": { "treasury": 500 },
  "changes": {
    "treasury": 750,
    "government": { "type": "council" }
  }
}
```

- `update-keyed` updates fields on the record stored at the exact object key.
- `insert-keyed` creates a record at a new object key. Its `record` is an object and does not need an `id` field.
- `delete-keyed` removes the record at that key and requires `confirm: true`.
- Keyed operations require an existing non-array object collection. They never treat an array as a keyed object or convert the data shape.
- Keys are exact and case-sensitive. Empty and prototype-sensitive keys (`__proto__`, `prototype`, and `constructor`) are rejected.
- Keyed updates use the same optional `expected` conflict guard as array updates.

Example keyed insert:

```json
{
  "type": "insert-keyed",
  "collection": "settlementData",
  "key": "location-new-village",
  "record": { "population": 250, "treasury": 0 }
}
```

Example keyed delete:

```json
{
  "type": "delete-keyed",
  "collection": "settlementData",
  "key": "location-obsolete",
  "confirm": true
}
```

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
- Keyed operations must target an existing object collection.
- Updates and deletes must resolve to exactly one record by ID.
- Expected-old-value mismatches stop the entire patch.
- Duplicate inserted IDs and duplicate IDs after patching are rejected.
- The patch is applied to a deep copy; the selected original remains untouched.
- The review reports every operation and before/after record counts for array and keyed-object collections.
- Unmodified fields and collections are preserved.
- Output is generated only after the entire patch validates.

Reference existence is not inferred generically because Currents collections have different reference schemas. Patches that change relationship, household, location, or other foreign-key fields should include the relevant reference updates together; domain-specific reference validation can be added as a later layer.

## Apply directly to browser storage

The **Use current browser world** action snapshots the currently loaded `window.masterData` envelope and runs the same patch preview and conflict checks used for uploaded exports. The **Apply patch to browser storage** action is only enabled for this source.

On confirmation, the patched envelope is passed through `importMasterDataText`, reusing the normal import pipeline for schema migration, validation, normalization, relationship-state reload, persistence, cache invalidation, and the `masterDataUpdated` event. If validation or saving fails, the import pipeline rejects the change and the existing world remains active. Unsaved changes must be flushable before the import can proceed; cross-tab storage conflicts therefore block the patch rather than silently overwriting another tab.

Uploaded-file patching remains a separate, download-only workflow and never writes to browser storage.
