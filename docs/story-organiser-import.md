# Story Organiser merge import

The Character Manager top bar now has a separate **Story** import action. It accepts the Hollow-compatible transfer file exported by Story Organiser (`format: "hollow-blades"`) when it contains both `data.characters` and `data.parentChildEdges`.

This is deliberately not the ordinary full-world Import action. The existing `importMasterDataText()` pipeline validates and replaces the complete `masterData` envelope. A character-only transfer must never be passed through that path because it could replace unrelated places, households, cultures, religions, relationships and other world data.

The Story action merges characters through `CharacterCreationCommands.createCharacter()` and family links through `FamilyCommands.setParent()`. Existing characters are matched by exact case-insensitive full name and are not overwritten. Re-importing the same file therefore does not duplicate exact-name matches or already-active parent links. It reports created, matched and skipped records.

Parent type mapping is explicit:
- `biological` → `biological`
- `legal` or legacy `adoptive` → `legal`
- `social`, `step` or `foster` → `social`
- `unknown` or any unrecognised value → skipped, not guessed

A missing birth year uses the current Currents year for character creation. A missing parent-edge start year uses the child's birth year where available, otherwise the current year. Unknown years are not converted to year zero. Ended edges are created and then ended at their recorded end year when one is present.

## Limits

- Existing characters are matched by unique exact names because Story's external IDs are not persisted into Currents' canonical character schema. If either the transfer or current world contains duplicate names, those ambiguous records are skipped and reported rather than silently collapsed.
- This is additive import, not bidirectional synchronisation. It does not update or delete existing characters.
- Fields without a safe one-to-one mapping are not imported.
- Unknown parent types are skipped and counted.
- The existing full-world Import remains unchanged and destructive by design; use it only for complete Currents backups.
- Browser verification against a disposable world is still required. Automated contract tests do not prove a live browser workflow.