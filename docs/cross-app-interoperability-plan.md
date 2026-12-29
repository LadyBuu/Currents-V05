# Story Organiser ↔ Currents Manager interoperability plan

**Status:** Currents V05 now has a dedicated character-only Story import and export path. Story source IDs are persisted on Currents characters, matched before names, and supplied supported fields can be merged without replacing unrelated world data. Story export contains only characters and parent-child edges. Real-data browser round-trip verification remains outstanding.

**Scope:** Character and family-relationship exchange between Story Organiser (Story Manager) and Currents Manager. The goal is safe, repeatable, bidirectional transfer without replacing unrelated project/world data.

## Current implementation (verified 2026-12-27)

### Currents ← Story: implemented

Currents Character Manager has a dedicated **Story** import action in `CharacterManager.html`. It accepts Story Organiser's Hollow-compatible transfer file:

- `format: "hollow-blades"`
- `data.characters`
- `data.parentChildEdges`

The import is separate from the full-world backup importer. It creates missing characters through `CharacterCreationCommands`, maps family links through `FamilyCommands.setParent()`, and does not replace the `masterData` envelope.

Current behaviour and known limitations are documented in [story-organiser-import.md](story-organiser-import.md). Currents now matches by incoming Currents ID or persisted Story source ID before using unique, case-insensitive full-name fallback. Ambiguous duplicate names are skipped. Supported supplied fields can be updated without replacing Currents-only fields. This remains an additive import/merge workflow, not automatic synchronisation.

### Story ← Currents: implemented

Currents has a dedicated Story export action that emits the native master-shaped envelope with only data.characters and data.parentChildEdges. Story's Currents adapter recognises this shape and stores Currents character IDs in externalIds.currents. The full-world Currents export remains separate. Live browser round-trip verification is still outstanding.

## Desired user workflow

1. In either app, export characters and their family relationships as a character-only transfer file.
2. In the receiving app, choose the dedicated import action, not the full application backup restore/import.
3. Preview new records, exact matches, ambiguous matches, unsupported fields and family links before committing.
4. Import additively by default. Existing unrelated records and application domains must remain untouched.
5. Re-importing the same file must not create duplicate characters or duplicate family links.

The two directions are exposed as dedicated actions:
- Currents Character Manager: **Story** import and Story-compatible character export.
- Story Manager: dedicated **Currents** character import, alongside the existing Hollow character import/export.

## Transfer contract

Prefer one documented, versioned character-transfer contract shared by both apps. The existing `hollow-blades` envelope can remain supported for backwards compatibility, but should not be treated as a guarantee that every Hollow-specific field has a meaningful Story or Currents equivalent.

Minimum envelope:

```json
{
  "format": "hollow-blades",
  "formatVersion": 1,
  "exportedAt": "ISO-8601 timestamp",
  "application": {
    "name": "Story Organiser or Currents Manager",
    "version": "application version"
  },
  "data": {
    "characters": [],
    "parentChildEdges": []
  }
}
```

If a future neutral format is introduced, give it a distinct format identifier and explicit version. Do not silently change the meaning of the existing format.

### Stable identity

Names are not reliable identifiers. They can change, repeat, or be displayed differently.

- Every exported character must carry its source application's stable character ID.
- The receiving app must retain a source reference (at minimum source application + source character ID) where its data model permits.
- Story already has an `extId` concept in its Hollow mapping. Audit its semantics before reusing it for multiple source systems; a single unqualified external ID is not enough if a character can originate in both apps.
- Currents now persists the Story source ID on imported characters and uses it for matching before the cautious unique-name fallback. Story stores Currents IDs in `externalIds.currents`. Keep source-system identity namespaced; do not collapse these into one unqualified external ID.
- During migration, use unique exact-name matching only as a cautious fallback. If either side has multiple candidates, skip and report the ambiguity. Never merge two people merely because their names look similar.
- Keep local IDs unchanged. Never overwrite a local primary key with an ID from the other app.

A suitable long-term representation is a collection of external references keyed by source system, e.g. `{ source: "story-organiser", sourceId: "..." }`, subject to each app's storage architecture.

## Character field mapping

Implement an explicit allow-list mapping in each direction. Do not copy arbitrary objects into the receiving schema.

Fields to map where a safe equivalent exists:

- Identity: first, middle and last names; nickname; alias; previous names; name history; display-name composition settings.
- Life dates/status: birth year, deceased status, death year, death cause and death age.
- Appearance: eyes, hair, skin, height, weight, build and appearance notes.
- Identity/personality: gender, attraction, sexuality, personality and notes, respecting the receiving app's existing field definitions.
- Currents-specific and Story-specific fields: specialty, combat notes, stats, magic, weapons, special moves, role/career and other app-only fields must be explicitly classified as mapped, preserved as source metadata, or unsupported. Do not silently discard them or invent an equivalent.

For every field, document:
1. source field and destination field;
2. conversion/normalisation rules;
3. whether an empty source value clears a destination value (default: no);
4. whether the field is safe to update on an existing match (default: no);
5. whether the field is unsupported or app-specific.

Portraits require special handling. A URL may not be portable or accessible in the other app. Preserve the reference only when safe; do not assume the image itself has been transferred.

## Family relationships

Transfer family links as explicit edges, not as embedded name lists.

Each edge should retain:
- source parent ID and child ID;
- parent type (biological, legal/adoptive, social, step/foster, or unknown);
- parent role (mother, father, or parent);
- start year and end year;
- ongoing/ended status;
- notes.

Requirements:

- Resolve edge endpoints through the character ID map created during import, never by display name alone.
- Preserve multiple legitimate parent relationships.
- Map types only where semantics are known. Unknown values must be reported and skipped, not guessed.
- Preserve ended relationships and their end years.
- Avoid duplicate active or ended edges using a stable comparison of endpoints, type, role and status/date.
- Validate self-links, missing endpoints and invalid dates before writing.
- Do not silently turn a former relationship into an ongoing one, or vice versa.

Currents currently uses typed parent-child edges. Story's current Hollow transfer exports `parentChildEdges`; verify that Story's stored edge schema and all supported relationship semantics are represented before claiming lossless round-tripping.

## Import safety and merge policy

- Character-only import must never call Currents' full-world `importMasterDataText()` replacement path.
- Story import must never route a character-only transfer through full Story backup restoration.
- Default to additive import. Do not delete records.
- The current Currents importer merges only its supported allow-listed fields on matched characters; it preserves Currents-only fields. Keep this explicit mapping and do not copy arbitrary source objects.
- Never clear a destination field just because the source omits it. Any future destructive or broad synchronisation behaviour needs a separate design.
- Run validation and build the complete import plan before writing any records.
- Where possible, commit the import as one logical operation or provide rollback if a later family-edge write fails.
- Report created, matched, updated, skipped and failed characters, plus created/matched/skipped/failed family links.
- Keep a clear distinction between import, merge and synchronisation. Bidirectional synchronisation, conflict resolution and deletion propagation are out of scope until separately designed.

## Implementation sequence

### Phase 1 — Contract and schema audit
- Compare the current Story character schema, Story family-edge schema, Currents character schema and Currents parent-child edge schema.
- Produce a field-by-field mapping table and identify lossy conversions.
- Decide how each app stores external references without changing local IDs.
- Confirm how portrait data is represented and whether file/blob transfer is needed.

### Phase 2 — Currents export
- [x] Add a character-only export using the native master-shaped envelope accepted by Story.
- [x] Include stable Currents character IDs and supported parent-child edges.
- [x] Exclude unrelated Currents domains and keep full-world backup export separate.

### Phase 3 — Story Currents import
- [x] Add a dedicated Currents import action in Story's character view.
- [x] Detect the Currents transfer shape and resolve characters through stable Currents IDs.
- [x] Map supported fields through an allow-list and preserve unrelated Story data.
- [x] Store Currents source IDs in the namespaced `externalIds.currents` reference.
- [ ] Verify relationship semantics and repeat-import behaviour with a disposable real dataset.
- [x] Keep ordinary Story backup restoration and Hollow import behaviour unchanged.

### Phase 4 — Identity and repeat-import safety
- [x] Upgrade Currents' Story importer to persist source references.
- [x] Use source references for matching before cautious unique-name fallback for legacy records.
- [x] Persist source references and match by source ID before cautious name fallback.
- [ ] Verify that importing the same file twice creates no duplicate characters or family links in a real-data browser round trip.
- [ ] Verify renamed characters still match through source IDs in that round trip.

### Phase 5 — Round-trip and regression verification
- Test Story → Currents, Currents → Story, and Story → Currents → Story with a disposable dataset.
- Include duplicate names, renamed characters, missing dates, portraits, multiple parents, all supported parent types, ended links, unknown types and malformed IDs.
- Confirm unrelated Story collections/projects and unrelated Currents domains are byte-for-byte or semantically unchanged.
- Test old Hollow exports and existing full backups to ensure backwards compatibility.
- Do not claim lossless round-trip until the test matrix passes and all intentionally unsupported fields are reported.

## Explicit non-goals

- Importing Currents locations, settlements, cultures, religions, governments, industries, education, events or other world domains into Story as part of this character bridge.
- Replacing either app's entire data store with a character-only file.
- Automatic two-way synchronisation, conflict resolution or deletion propagation.
- Changing Currents application code as part of this documentation task.

## Handoff note

Both directional character-transfer actions and durable source references are implemented. The remaining work is a disposable real-data browser round trip, validation of all supported relationship semantics, and a field-by-field report of intentionally unsupported fields. Do not describe the bridge as lossless until that verification passes.
