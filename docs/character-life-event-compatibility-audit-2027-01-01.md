# Character Life-Event Compatibility Audit — 2027-01-01

## Scope

Gate A of ANNUAL-01: preserve character life facts across new character creation, legacy records, historical selected-year snapshots, schema migration, and world import/export.

This audit is limited to character-owned life facts. Cross-domain consequences of death and resurrection remain in Gate B.

## Canonical contract

- `lifeEvents` is the dated source history for death and resurrection.
- Event years are canonical integer world years, including year zero and BCE years.
- Event array order is meaningful only for events sharing an effective year. Across different years, the effective year determines order.
- The legacy top-level `deathYear` and death-detail fields remain as a compatibility summary for the current/last death. They are not a replacement for a complete multi-life event stream.
- Historical reads are pure. Compatibility projection may interpret a missing legacy death event from the retained top-level `deathYear`, but it never writes the inferred event back to the character.
- Unknown dated event types are preserved by the factory and import pipeline. Current life-state resolution is driven by `death` and `resurrection` events.

## Changes in this Gate A follow-up

1. **Schema v9:** character records are normalized with a `lifeEvents` array. The v8 → v9 envelope migration is lossless; it does not invent or reorder historical events. Legacy top-level death fields remain intact.
2. **New character creation:** the character factory now emits `lifeEvents: []` for living characters and seeds a dated death fact when a new character is created with `isDeceased: true` and a valid `deathYear`. This includes the CSV/XLSX bulk-import path, which already funnels through the factory.
3. **Pre-built character compatibility:** supplied life-event arrays are validated and preserved. Legacy pre-built records without the field remain accepted; storage normalization supplies the empty array.
4. **Legacy partial histories:** the pure life-state resolver now considers a retained top-level death year when a partial `lifeEvents` array omits that death. The virtual fact is used only for the read, is not duplicated when a matching death event exists, and respects same-year event ordering using the current snapshot state.
5. **Import validation:** life-event entries must be dated plain objects with a non-empty event type and valid world year; events before birth are rejected. When a selected world year is available, the imported `isDeceased` flag is checked against the dated history at that year. This permits valid historical snapshots and resurrected characters whose legacy top-level `deathYear` remains populated.
6. **Round-trip coverage:** tests cover v8 → v9 migration, existing multi-life event preservation, living-after-resurrection imports, factory-created death events, partial legacy histories, and import/export serialization.

## Deliberate non-migrations

- No date is invented for an undated legacy death.
- Existing `lifeEvents` arrays are not sorted or rewritten. Same-year ordering is preserved exactly.
- The v8 → v9 migration does not synthesize death events from top-level fields. The resolver provides a non-mutating compatibility projection; a later explicit edit/restore can write a missing fact when it has enough evidence.
- The migration does not rewrite `isDeceased` to match the currently selected year. That flag is validated against the imported `currentYear`, but historical selection remains a read projection rather than an import-time repair operation.

## Verification

Focused regression coverage is added in:

- `tests/character-life-event-contract.test.js`
- `tests/historical-character-state.test.js`
- `tests/storage-schema-migrations.test.js`

Merged in PR #309. Final PR-head verification passed: Node **883 passed, 0 failed**; Chromium **92 passed, 0 failed, 1 skipped**.
