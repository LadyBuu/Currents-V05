# Relationship Module

**Location:** `js/relationships/`  
**Canonical storage:** `masterData.data.relationships`  
**Public entry point:** `window.Relationships`  
**UI consumers:** Character Manager Romance and Friendship tabs, plus the relationship creation/edit modals.

This guide describes the current implementation. The older `relationship-docs.txt` remains a detailed architecture and historical change log; its original `js/social/` paths are obsolete. Current source paths are under `js/relationships/`.

## Scope and ownership

The Relationship domain stores non-family social and professional relationship edges between characters. It owns relationship type/status vocabulary, the canonical edge collection, validation, queries, domain rules, commands, cross-domain integrations, and relationship UI metadata.

It does not own:
- Character identity, life status, age, or canonical character fields.
- Parentage, sibling, or other family edges. Those belong to the Family domain.
- Apprenticeship lifecycle. That belongs to `ApprenticeshipCommands`.
- Professional role definitions or skill progression.
- Character location or movement history. Those belong to Location.
- Household membership or residence occupancy.
- The shared character picker or location hierarchy controls.

## File map

| Area | Files | Responsibility |
|---|---|---|
| Vocabulary and primitives | `relationship-types.js`, `relationship-utils.js` | Archetypes, statuses, attributes, direction, categories, IDs/pair keys and structural helpers. |
| Canonical data | `relationship-state.js` | Hydration, normalized edge records, indexes, subscriptions, mutation application and integrity checks. |
| Core read/write API | `relationship-queries.js`, `relationship-commands.js` | Pair/type/character queries and validated structural create/update/end/remove operations. |
| Romance | `romance-rules.js`, `romance-queries.js`, `romance-commands.js` | Dating, committed relationships, status/attribute policy, partner queries and widowhood. |
| Affairs | `affair-rules.js`, `affair-queries.js`, `affair-commands.js` | Affair lifecycle, secrecy/discovery risk and consequences. |
| Friendship | `friendship-rules.js`, `friendship-queries.js`, `friendship-commands.js`, `modals-friendship.js` | Friendship creation, strength/events, ending and bulk friendship workflows. |
| Conflict | `rivalry-rules.js`, `rivalry-queries.js`, `rivalry-commands.js` | Rivalry/enmity lifecycle and escalation/de-escalation. |
| Jealousy | `jealousy-rules.js`, `jealousy-queries.js`, `jealousy-commands.js` | Jealousy evaluation and annual confrontation processing. |
| Professional | `professional-rules.js`, `professional-queries.js`, `professional-commands.js` | Shared professional relationship edges, employment and guild membership. Apprenticeship lifecycle remains separate. |
| Matching and graph | `matchmaking-rules.js`, `matchmaking-queries.js`, `relationship-finder-queries.js` | Match evaluation and relationship graph traversal. |
| Integration and presentation | `relationship-integrations.js`, `relationship-ui-metadata.js` | Death/delete cascades, annual integration hooks, labels, icons and presentation metadata. |
| UI and startup | `modals-relationship.js`, `relationship-bootstrap.js` | Relationship creation UI and load-time dependency/API verification. |
| Character tabs | `js/tabs/character-romance-tab.js`, `js/tabs/character-friendship-tab.js` | Character-scoped relationship lists and actions. |

## Relationship model

The canonical collection is a flat array at `masterData.data.relationships`. A record represents an edge between two character IDs, with a stable record ID, archetype/type, status, participants, start/end years, attributes, metadata and timestamps.

The core state layer maintains indexes by ID, character, type and unordered pair. Treat those indexes as derived state; never edit them manually or persist a second relationship graph.

Family edges are intentionally absent. Do not represent parentage or siblinghood as ordinary relationship records. Use Family commands and queries.

Direction matters for professional edges:
- Apprenticeship: participant A is master, participant B is apprentice, but creation/progression/termination is owned by ApprenticeshipCommands.
- Mastership: A is master, B is expert.
- Employment: A is employer, B is employee.
- Guild membership: A is guild, B is member.

Symmetric edges include romance, friendship, rivalry and enmity. Use the domain queries rather than comparing participant fields manually.

## Character selector convention

All character browsing/selection must use the shared `window.openCharacterSelector(options)` component. Do not create relationship-specific searchable character lists, hand-built dropdowns, or bespoke filtering controls.

Current Character Manager flows:
- Romance tab: `_onAddRelationship()` opens the shared selector for the second participant, excludes the subject, then calls `openRelationshipModal()`.
- Romance tab affair creation: `_onCreateAffair()` uses the same shared selector.
- Friendship tab: `_onAddFriend()` uses the shared selector before calling `openFriendshipModal()`.

Keep the subject fixed and pass its ID in `excludeIds`. Preserve the intended filters and validate the selected ID again in the callback. Do not replace these flows with custom selects.

The relationship creation modal itself receives two already-selected character projections. It is not a character picker and should remain that way.

## Location picker and movement convention

The Relationship domain does not own a free-form location field or a location hierarchy. Relationship records do not store a location ID. There is therefore no relationship-specific hierarchical location dropdown to replace.

The creation modal may offer a movement decision when two participants currently live in different places:
- Keep the relationship long-distance.
- Move participant A to participant B's current place.
- Move participant B to participant A's current place.

This is not a location selector. It offers only the two participants' already-known current locations. A selected move is recorded through `LocationCommands.recordMove()`; the Relationship domain must never directly mutate a character's location fields.

If a future relationship workflow needs the user to choose an arbitrary place, it must use the shared cascading parent-to-child location dropdown from `js/selectors/locationDropdown.js`, save the deepest selected place ID, and resolve its display name through LocationQueries. Do not build a flat location select or store a display path.

The creation modal displays readable place names, not internal location IDs. If a character's age is unavailable, their known location should still be displayed.

## Creation and lifecycle

Use the archetype-specific command namespace for domain operations. The unified modal dispatches supported archetypes to their owning commands.

- Dating and committed romance use RomanceCommands, except explicit/implicit affairs, which route through AffairCommands.
- Friendship uses FriendshipCommands.
- Rivalry and enmity use RivalryCommands.
- Employment, mastership and guild membership use ProfessionalCommands.
- Apprenticeship creation and lifecycle use ApprenticeshipCommands.

The core `RelationshipCommands` layer is a structural primitive. It validates record shape, chronology, IDs, attributes and state application; it does not replace archetype-specific rules.

Ending a relationship preserves the historical edge with an ended status and end year. Hard removal is for a record created in error and must not be used as an ordinary breakup, resignation or end-of-friendship action. The delete UI explicitly warns that hard deletion removes the record from current and former history.

## Cross-domain boundaries

- **Character:** identity, death facts and character history. Relationship integrations respond to lifecycle events; they do not own character records.
- **Family:** kinship classification and family-edge storage. The creation modal may show a non-blocking kinship warning.
- **Location:** movement and location history. Relationship UI calls `LocationCommands.recordMove()`.
- **Household:** optional household membership workflows triggered after a relationship is created. HouseholdCommands owns membership changes.
- **Apprenticeship:** lifecycle and professional knowledge progression.
- **Roles/Skills:** role and skill lookups/progression used by professional/apprenticeship workflows.
- **Random:** jealousy and affair processing use the canonical `window.Random` source.

A relationship can be successfully created even if a later optional movement or household integration fails. The UI reports that partial outcome; do not imply the entire multi-domain operation was atomic.

## Load order

The authoritative script order is the relevant manager page's HTML. In CharacterManager, the shared Character Selector loads before relationship tabs, and the Location dropdown helper loads before the Location subsystem and relationship modal.

The relationship core loads in dependency order:
1. Relationship types and utilities.
2. Relationship state.
3. Relationship queries and commands.
4. Professional rules, queries and commands (required by ApprenticeshipCommands).
5. Apprenticeship subsystem.
6. Romance, Friendship, Rivalry, Jealousy, Affair and Matchmaking rules/queries/commands.
7. Relationship finder, UI metadata, integrations and modals.
8. Relationship bootstrap last.

Do not copy a load order from this guide into another manager without checking that page's script tags. The bootstrap's required-module/global/method manifest is the executable dependency contract. Annual jealousy and affair processing use the canonical `getCurrentYear()` accessor required by that manifest; do not reintroduce the obsolete `getCurrentYearSafe()` alias.

## Public APIs

The canonical namespaces include:
- `RelationshipState`: hydration, snapshots, indexes, subscriptions and integrity validation.
- `RelationshipQueries`: reads across IDs, pairs, participants, types and statuses.
- `RelationshipCommands`: structural create, batch create, update, end, widow, remove and attribute primitives.
- `RomanceCommands`, `AffairCommands`, `FriendshipCommands`, `RivalryCommands`, `JealousyCommands`, `ProfessionalCommands`: archetype-specific workflows.
- `RelationshipFinderQueries`: graph/family/social traversal.
- `RelationshipIntegrations`: cross-domain lifecycle handlers.
- `Relationships`: verified public subsystem entry point.

Check each namespace's exported methods in its source before calling it. The bootstrap checks required internal methods at startup and should be updated whenever a new internal cross-module call is introduced.

Commands return structured success/failure results. Always inspect `success`, `code`, `message`, warnings and partial-completion details before refreshing UI or starting dependent work.

## Manual JSON editing and validation

Direct edits bypass command validation, index maintenance, integration hooks, event logging and persistence boundaries. Back up the entire save before editing.

For `masterData.data.relationships`:
- Keep the collection an array.
- Keep every record ID unique and non-empty.
- Ensure both participant IDs resolve to existing characters.
- Ensure the archetype and status are known values.
- Keep participant A and B different.
- Use numeric years or `null`; an end year cannot precede the start year.
- Keep attributes as an array and metadata as a plain object.
- Preserve direction for professional edges.
- Do not put family relationships in this collection.
- Do not manually edit derived indexes or in-memory maps.

Use strict JSON: double-quoted keys and strings, no comments, no trailing commas, and no `undefined` or `NaN`. After editing, reload through the normal application path and run RelationshipState integrity validation. Also inspect Character/Family integrity if the edit touches death, kinship or character references.

## Troubleshooting

**A character cannot be selected**  
Check that the shared selector script loads before the tab, that the subject ID is excluded intentionally, and that the configured filters match the intended living/deceased policy.

**A location displays as an ID**  
The UI should resolve the place through LocationQueries. Do not expose the stored location ID as display text.

**A move does not happen after relationship creation**  
Check the LocationCommands result. The relationship may still have been created; the modal reports movement failure separately. Inspect location history before retrying to avoid duplicate moves.

**A relationship appears twice**  
Check pair/type queries and active-edge constraints in the owning domain rules. Do not remove records by editing the array directly.

**A former relationship disappears**  
Check whether a hard-delete command was used instead of the domain's end command.

**A bootstrap error names a missing method**  
Compare the call site with the namespace exports and update the bootstrap manifest only after the method is actually implemented and loaded.

## Developer checklist

- [ ] Keep character selection on `openCharacterSelector`.
- [ ] Keep arbitrary place selection on the shared cascading Location dropdown.
- [ ] Keep character location writes inside LocationCommands.
- [ ] Keep relationship record writes inside RelationshipCommands/owning domain commands.
- [ ] Keep family edges in Family.
- [ ] Keep apprenticeship lifecycle in ApprenticeshipCommands.
- [ ] Preserve ended records for history; hard-delete only genuine mistakes.
- [ ] Check all structured command results and partial failures.
- [ ] Update bootstrap manifests, tests and this README when contracts change.
