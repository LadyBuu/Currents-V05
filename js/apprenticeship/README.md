# Apprenticeship Module

**Domain:** `js/apprenticeship/`  
**UI surfaces:** Role Manager (`RoleManager.html`) and Education Manager  
**Detailed reference:** `apprenticeship-doc.txt`

This README describes the apprenticeship subsystem as implemented, including its ownership boundaries, data model, workflows, public APIs, selector conventions, and safe manual JSON editing.

## What the module does

The apprenticeship subsystem models a directional professional training relationship between two characters:

- Participant A is the **master**.
- Participant B is the **apprentice**.
- The relationship is tied to one role ID.
- The apprentice's skill remains on the Character-owned profession record.
- The apprenticeship edge records the training relationship, stage, notes, and teaching history.

The subsystem coordinates Character, Role, and Relationship domains. It does not replace or duplicate their records.

## Files and responsibilities

| File | Responsibility |
|---|---|
| `apprenticeship-constants.js` | Status/party vocabulary, stage metadata, and teaching defaults derived from SkillUtils. |
| `apprenticeship-rules.js` | Pure validation and policy: creation, stage calculation, teaching, progression, completion, and status transitions. |
| `apprenticeship-queries.js` | Read-only queries and stable apprenticeship projections. Reads relationship edges and canonical profession skill. |
| `apprenticeship-commands.js` | Lifecycle mutations, skill progression, teaching records, completion/cancellation, cleanup, and persistence boundary. |
| `professional-knowledge-commands.js` | Professional knowledge preservation and death-inheritance workflows across roles. |
| `modals-apprenticeship.js` | Create/edit/details/tree/find-master dialogs. Calls commands and persists successful modal actions. |
| `../relationships/professional-commands.js` | Shared directional professional-edge mutation primitives. |
| `../relationships/professional-queries.js` | Generic professional relationship projections and reads. |
| `../relationships/professional-rules.js` | Shared professional relationship type and transition policy. |
| `../tabs/role-apprenticeships-tab.js` | Role-scoped apprenticeship list and create/progress/complete/terminate UI in Role Manager. |
| `../tabs/education-apprenticeship-tab.js` | Settlement-scoped apprenticeship roster in Education Manager. |

The older `apprenticeship-doc.txt` contains a more extensive dependency audit and implementation notes. Keep it alongside this concise module guide.

## Ownership boundaries

| Information | Canonical owner |
|---|---|
| Character identity, names, life status, and profession records | Character |
| Role catalogue and specialization definitions | Role |
| Profession skill level | Character profession record, read/written through CharacterCommands and RoleCommands |
| Apprenticeship relationship, participants, status, dates, and metadata | RelationshipState, written through ProfessionalCommands |
| Apprenticeship rules and lifecycle orchestration | ApprenticeshipRules / ApprenticeshipCommands |
| Location hierarchy and current character location | Location / world |
| UI and form interaction | Apprenticeship modals and tabs |

Do not add an independent `masterId`, `apprenticeId`, or skill catalogue to a new top-level apprenticeship collection. The relationship edge is the canonical link.

## Canonical data model

Apprenticeships are stored in `masterData.data.relationships`, not in a separate `masterData.data.apprenticeships` array.

A relationship record has the shared relationship-edge shape. An apprenticeship uses:

- `type`: the canonical apprenticeship archetype (normally `apprenticeship`).
- `participantA`: master character ID.
- `participantB`: apprentice character ID.
- `status`: ongoing or ended according to the relationship lifecycle.
- `startYear`: training start year.
- `endYear`: populated when the edge is ended.
- `metadata.roleId`: canonical role ID. Required to distinguish concurrent apprenticeships between the same pair.
- `metadata.roleName`: display-name snapshot.
- `metadata.startSkill`: apprentice's skill when the apprenticeship was created.
- `metadata.stage`: stage ID derived from the canonical SkillUtils tier.
- `metadata.teachingHistory`: array of teaching and annual-progression history entries.
- `metadata.notes`: free-text notes.

The apprentice's current skill is stored on the Character's profession entry for `metadata.roleId`. It is not read from `metadata.skillLevel`; that is not the canonical skill source.

### Stage and teaching thresholds

The stage taxonomy is derived from `SkillUtils`. Do not hardcode a second set of skill boundaries in UI or JSON tooling.

Current teaching constants are derived or configured in `apprenticeship-constants.js`:

- Minimum master skill: Journeyman threshold.
- Minimum completion skill: Expert threshold.
- Default initial skill: 10.
- Default progress gain: 5.
- Valid skill range: 0–100.

If SkillUtils changes its tier boundaries, the apprenticeship stage table follows those boundaries at load time.

## User workflows

### Role Manager

The Apprenticeships tab is scoped to the currently selected role. It shows the master/apprentice pair, role, canonical apprentice skill, stage, status, dates, specializations, and notes.

Creating an apprenticeship now uses the shared `openCharacterSelector()` for **both** parties:

1. The master selector is restricted with `allowedIds` to living role holders who meet the teaching-skill threshold.
2. The apprentice selector excludes the chosen master and any apprentice already training under that master for the same role.
3. The selected records are resolved to full character projections.
4. The canonical create modal collects role skill, start year, and notes, then calls ApprenticeshipCommands.

Do not reintroduce a private `<select>`, prompt, or hand-built character list for either party. The shared selector is loaded by `RoleManager.html` through `js/selectors/modals-char-selector.js`.

Progress, complete, and terminate actions use ApprenticeshipCommands and persist once after a successful command.

### Education Manager

The Education Manager Apprenticeship tab is scoped by the settlement selected in its sidebar. It includes a relationship when either the master or apprentice is currently in that settlement. This is a context supplied by the manager; the apprenticeship tab does not ask the user to select a location again.

It provides role and status/search filters, plus view, progress, complete, and terminate actions. Per-settlement filter and selected-role preferences are stored in localStorage UI preferences, not in the canonical apprenticeship records.

### Find masters by location

`openFindMasterByLocationModal(locationId, roleId, onSelect)` accepts a location ID that has already been selected by its caller. It displays eligible masters for that location and role.

There is no apprenticeship-owned location dropdown in this module. The Role Manager is role-scoped, while the Education Manager receives its settlement from the sidebar. Do not add a flat, duplicate location picker to either surface. If a new workflow genuinely needs the user to choose a location, use the application's cascading parent-to-child location picker convention and store the deepest selected location ID. Display full hierarchy labels where locations are shown.

The shared Character Selector also has its own location filter. That filter belongs to the shared selector component, not to the apprenticeship module.

## Public API map

### `ApprenticeshipQueries`

Read-only surface. Important methods include:

- `getSkillLevel(characterId, roleId)`
- `getProfessionRecord(characterId, roleId)`
- `getApprenticeship(masterId, apprenticeId, roleId)`
- `getOngoingApprenticeships(masterId, apprenticeId)`
- `getOngoingApprenticeship(masterId, apprenticeId)`
- `getApprenticeshipById(id)`
- `getApprenticeshipDetails(masterId, apprenticeId, roleId, options)`
- `getApprenticeshipDetailsById(id)`
- `getApprentices(characterId, activeOnly)`
- `getMasters(characterId, activeOnly)`
- `getAllApprenticeships(filter)`
- `getActiveApprenticeships()`
- `getApprenticeshipsByMaster(masterId)`
- `getApprenticeshipsByApprentice(apprenticeId)`
- `getApprenticeshipsByRole(roleId)`
- `getTeachableSkills(masterId)`
- `findPotentialMasters(roleId, locationId, minSkillLevel)`

A pair can have concurrent apprenticeships for different roles. Pass `roleId` to singular pair lookups and write commands. Use the plural query when the role is not known.

### `ApprenticeshipCommands`

Mutation surface. Important methods include:

- `createApprenticeship(args)`
- `updateApprenticeship(masterId, apprenticeId, updates)`
- `progressApprenticeship(masterId, apprenticeId, amount, roleId)`
- `teachSkill(masterId, apprenticeId, methodId, roleId)`
- `teachSpecialization(masterId, apprenticeId, specialization, roleId)`
- `completeApprenticeship(masterId, apprenticeId, roleId)`
- `terminateApprenticeship(masterId, apprenticeId, roleId, reason, endYear)`
- `cancelApprenticeship(masterId, apprenticeId, roleId, reason)`
- `removeAllReferencesTo(characterId)`
- `advanceApprenticeshipSkills(year)`
- `persist()`

Commands return structured results. Successful mutations do not all persist independently: modal and batch callers must flush once at the documented transaction boundary. Do not add direct `saveMasterData()` calls inside individual command operations.

### `ApprenticeshipRules`

Pure policy methods include stage lookup, skill validation/clamping, creation validation, status-transition validation, teaching outcome calculation, annual progress calculation, completion eligibility, and teaching eligibility. Rules do not read or mutate application state.

### Modal entry points

- `openCreateApprenticeshipModal(master, candidate, onSuccess)`
- `openEditApprenticeshipModal(masterId, apprenticeId, roleId, onSuccess)`
- `openApprenticeshipDetailsModal(masterId, apprenticeId, roleId, onClose)`
- `openViewMasterTreeModal(masterId, onClose)`
- `openFindMasterByLocationModal(locationId, roleId, onSelect)`

## Safe manual JSON editing

Manual editing is for repairs or migrations, not the normal write path. Prefer the public commands because they validate role references, skill ranges, participant direction, duplicate active records, and lifecycle transitions.

If you must edit an exported master-data JSON file:

1. Make a separate copy before editing.
2. Find the top-level `data.relationships` array.
3. Locate the relationship with the correct apprenticeship type and ID.
4. Preserve its relationship ID and participant IDs unless you are intentionally repairing those exact references.
5. Keep Participant A as the master and Participant B as the apprentice.
6. Ensure `metadata.roleId` references an existing role in `data.roles`.
7. Keep `metadata.stage` consistent with the apprentice's canonical profession skill and SkillUtils tier.
8. Keep `metadata.teachingHistory` as an array and `metadata.notes` as a string.
9. Ensure the apprentice has a Character profession record referencing the same role ID. Its `skillLevel` must be a finite number from 0 to 100.
10. Preserve the shared relationship fields and valid status/date values. Do not create a second active edge for the same master, apprentice, and role.
11. Run the application's import validation and inspect the resulting roster before continuing work.

A minimal illustrative edge (IDs and dates are examples only):

```json
{
  "id": "relationship-example",
  "type": "apprenticeship",
  "participantA": "character-master",
  "participantB": "character-apprentice",
  "status": "ongoing",
  "startYear": 1200,
  "endYear": null,
  "metadata": {
    "roleId": "role-example",
    "roleName": "Smith",
    "startSkill": 10,
    "stage": "untrained",
    "teachingHistory": [],
    "notes": ""
  }
}
```

This example shows the apprenticeship-specific fields only. The application's actual relationship schema may include additional shared fields; retain them when editing a real record.

### Validation checklist

- [ ] JSON parses without syntax errors.
- [ ] The envelope has the current supported schema version.
- [ ] `data.relationships` remains an array.
- [ ] The apprenticeship archetype is valid.
- [ ] Both participant IDs resolve to characters.
- [ ] Participant A is the master; Participant B is the apprentice.
- [ ] `metadata.roleId` resolves to an existing role.
- [ ] The apprentice has the matching profession record.
- [ ] Profession skill is finite and within 0–100.
- [ ] Stage agrees with SkillUtils.
- [ ] Teaching history is an array.
- [ ] Status and dates agree with the relationship lifecycle.
- [ ] No duplicate active apprenticeship exists for the same pair and role.
- [ ] Import validation succeeds and the UI projection displays the expected names and role.

## Load order and integration

The normal dependency sequence is:

1. Core storage, accessors, world, and time.
2. Character and Role state/queries/commands.
3. Relationship types, state, queries, commands, and professional rules/commands.
4. SkillUtils.
5. Apprenticeship constants.
6. Apprenticeship rules.
7. Apprenticeship queries.
8. Apprenticeship commands and professional knowledge commands.
9. Apprenticeship modals.
10. Role and Education tab renderers.

The actual page script order is authoritative. If a module throws a missing-dependency error, fix the script order or missing dependency; do not hide it with an empty-array fallback.

## Troubleshooting

| Symptom | Check |
|---|---|
| No eligible master | The character must hold the selected role, be living, and meet the minimum teaching skill. |
| Master selector is unavailable | Confirm `selector-base.js`, `character-picker-kit.js`, and `modals-char-selector.js` load in RoleManager after their dependencies. |
| Candidate already appears unavailable | The chosen master is excluded, as are existing ongoing apprentices for the same role. |
| Wrong skill or stage displayed | Check the apprentice's Character profession record. The edge metadata is not the skill authority. |
| Multiple apprenticeships between the same pair | Include role ID in lookups and commands; the pair may train in more than one role. |
| Education tab appears empty | Confirm a settlement is selected and check the current locations of both participants. Either participant can bring the relationship into scope. |
| Find Masters returns no results | Check the supplied location ID, role ID, settlement query, and minimum master skill. |
| Mutation appears only in memory | Check the caller's single persist boundary and `saveMasterData()` result. |

## Maintenance rules

- Keep role, character, relationship, and location ownership boundaries intact.
- Read skill through CharacterCommands; never treat relationship metadata as canonical skill.
- Route edge mutations through ProfessionalCommands.
- Route lifecycle policy through ApprenticeshipRules and ApprenticeshipCommands.
- Require role ID for pair-specific reads and writes.
- Use the shared Character Selector for every single-character choice.
- Use cascading location selectors only when the workflow actually asks the user to choose a location; never invent a redundant picker for a manager that already supplies location context.
- Update this README and `apprenticeship-doc.txt` when public APIs, data shape, dependencies, or workflow behavior change.
