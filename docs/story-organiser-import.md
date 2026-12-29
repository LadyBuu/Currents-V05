# Story Organiser merge import and export

Currents Character Manager has dedicated **Story** import and **Story export** actions. The export transfers characters, parent-child family edges and social relationship records. They are separate from the full-world backup controls.

## Import

The Story import accepts Story's `hollow-blades` envelope and never calls `importMasterDataText()` or replaces the Currents `masterData` envelope. Matching order is: incoming `externalIds.currents` when it identifies a local Currents character, a stored `externalIds.storyOrganiser` reference, then cautious unique case-insensitive name matching for legacy transfers. Ambiguous names are skipped.

Currents stores the Story character ID in the canonical character `externalIds.storyOrganiser` object. Matched characters receive only supported, explicitly supplied, non-empty field updates. Unrelated Currents-only fields are retained. Family links resolve through the imported character ID map and merge additively. Unknown parent types are skipped rather than guessed.

## Export

Story export creates a native master-shaped envelope containing `data.characters`, `data.parentChildEdges` and `data.relationships`, which Story's Currents adapter recognises. The ordinary Export button remains the full-world backup. Exported character IDs are Currents' stable local IDs. Social records preserve their relationship ID, archetype, status, participants, start/end years, attributes and metadata. No places, households, cultures, religions, industries, settlements, events or other simulation domains are included.

## Safety and limits

- Character-only import never calls the destructive full-world importer.
- Missing fields and absent edges are not deletions.
- External character references are stored in the canonical character schema and survive persistence.
- App-specific fields without a safe equivalent are not mapped.
- Browser verification against a disposable world and a real round trip remain required before claiming lossless interchange.
