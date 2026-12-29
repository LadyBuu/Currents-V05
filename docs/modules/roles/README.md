# Role Manager

**Page:** `RoleManager.html`  
**Domain:** `js/roles/`

This guide documents the Role domain as it is currently implemented. Role Manager maintains the shared role catalogue and the UI for assigning roles to characters, viewing role holders, managing skills, and maintaining categories. Character profession records remain owned by the Character domain.

## Responsibilities and ownership boundaries

Role Manager owns:
- The role catalogue: role definitions, category references, specializations, gender restrictions, base salary, literacy requirements, icon name, and notes.
- Custom role categories.
- Role assignment policy and the commands that coordinate character profession writes.
- Role queries, role statistics, role selection, and Role Manager presentation.
- Role-domain events and persistence flushes.

Role Manager does **not** own:
- Character identity, names, birth/death facts, current location, or profession records. These belong to Character.
- The place catalogue, location hierarchy, or character movement. These belong to Location and Character.
- Skill-tier definitions and teaching thresholds. These are supplied by `SkillUtils` and the role constants mirror the relevant thresholds.
- Household, enterprise, education institution, or settlement records. Other domains may reference role IDs, but they remain the owning domains' records.

A role definition is a catalogue entry. A character holding that role is a Character-owned profession entry that references the role ID. Do not copy profession records into `masterData.data.roles`.

## Files and responsibilities

| File | Responsibility |
|---|---|
| `role-constants.js` | Default categories, salary ranges/suggestions, literacy levels, and teaching thresholds. |
| `role-state.js` | Canonical role/category hydration, normalization, defensive reads, indexes, subscriptions, and in-memory state mutations. |
| `role-queries.js` | Read-only role searches, category queries, role-holder lookups, eligibility, location enumeration, and statistics. |
| `role-commands.js` | Validated role/category mutations, assignment/removal commands, skill overrides/progression, salary/literacy updates, events, and persistence. |
| `role-system.js` | Role-domain integration and compatibility surface for the wider application. |
| `role-ui-list.js` | Role list, detail panel, role-holder presentation, and UI rendering. |
| `modals-roles.js` | Create/edit/delete role, assign/bulk-assign, role-holder, skill, and category management modals. |
| `modals-role-select.js` | Reusable role picker and grouped role-management selector. |
| `skill-utils.js` | Skill tier, skill label, and teaching-threshold utilities used by role workflows. |
| `RoleManager.html` | Page shell, script dependencies/load order, tab wiring, and bootstrap. |

## Canonical data

Role data is stored in the application's shared `masterData.data` object:

| Collection | Purpose |
|---|---|
| `roles` | Canonical role catalogue. |
| `roleCategories` | Custom and persisted category definitions. |

RoleState rebuilds its lookup caches from these collections during initialization/hydration. Its public read methods return defensive copies; do not mutate a role returned by `getRole()` and expect the canonical record to change.

### Role record

The normalized role shape is:

- `id`: unique role ID.
- `name`: display name.
- `category`: category ID, defaulting to the uncategorized category.
- `icon`: registered icon name, default `CIRCLE`.
- `specializations`: array of specialization names.
- `notes`: free-text notes.
- `genderRestriction`: `both`, `male`, or `female`.
- `baseSalary`: finite number within `RoleConstants.MIN_SALARY` and `MAX_SALARY`.
- `requiresLiteracy`: boolean.
- `literacyLevel`: valid required literacy level when literacy is enabled; otherwise `null`.

RoleState normalizes legacy or incomplete role records. For new records, use `RoleCommands.createRole()` so validation, ID generation, normalization, notification, and persistence synchronization all occur through the domain boundary.

### Category record

Custom categories are keyed by category ID in `roleCategories`. Each category entry contains:
- `id`: category ID.
- `name`: display name.

Default categories are defined in the frozen `RoleConstants.DEFAULT_ROLE_CATEGORIES` catalogue. The uncategorized category is mandatory and cannot be removed through persisted category data.

## Character profession records

Assignments are stored by CharacterCommands as profession records on the character. RoleCommands coordinates the write through the Character command layer; Role Manager must not directly mutate `character.professions` or any legacy profession field.

A newly assigned profession includes:
- `id`: referenced role ID.
- `name`: role name snapshot.
- `skillLevel`: number from 0 to 100.
- `startYear`: explicit start year or current year.
- `primary`: whether this is the character's primary profession.
- `notes`: assignment notes.
- `specs`: character-specific specialization list.
- `baseSalary`: salary snapshot from the role at assignment.
- `customSalary`: optional per-character salary override.
- `salaryHistory`: salary change history.
- `salaryLastCalculated`: salary calculation watermark.
- `paysSalary`: whether the profession participates in salary payments.

Assignment may update an existing profession rather than create a duplicate. Existing skill and start-year values are updated according to the command options. Gender restrictions and deceased-character checks are enforced by the command layer. The UI's eligibility query also excludes deceased characters and applies role gender restrictions.

Literacy is stored as a requirement on the role definition. It is not a separate Character-owned field. Do not assume the assignment command itself rejects a character based on literacy; inspect the current eligibility/assignment policy before changing that behaviour.

## Role Manager workflows

### Create and edit roles

The create/edit modals collect name, category, gender restriction, icon name, base salary, literacy requirement, specializations, and notes. Category changes can affect the role's grouping throughout the application. RoleCommands validates category IDs, gender values, salary bounds, and literacy levels.

The icon field stores a registered icon key from `icons.js`; it does not store SVG markup or an emoji.

### Assign one character

Single assignment uses the shared `openCharacterSelector()` component. RoleQueries supplies the allowed character IDs based on the selected role's current eligibility rules. The selector provides the application's common search, gender, status, age, role, and other character filters. After selecting a character, the assignment details modal collects skill level and optional notes.

Do not replace this flow with `prompt()`, `confirm()`, a private character dropdown, or a hand-built single-character list.

### Bulk assignment

Bulk assignment intentionally supports selecting multiple eligible characters at once. It uses a dedicated multi-select list because the shared Character Selector is a single-selection component. The list preserves selected IDs while filters are changed and supports Select All / Select None for the currently eligible filtered set.

The location filter is a cascading hierarchy:
- The first level lists root places.
- Selecting a place adds its child level.
- The deepest selected place is the active filter.
- Selecting a parent includes characters located at that place or anywhere below it in the location hierarchy.
- The UI displays readable place names and hierarchy paths, not raw location IDs.

Location resolution uses the current character location accessor and Location domain queries. It does not write or move characters.

### Remove assignments and view holders

Role removal goes through `RoleCommands.removeRoleFromCharacter()`, which delegates to CharacterCommands. The role-holder modal reads role details through RoleQueries and Character projections. Removing a role from a character is not the same as deleting the role definition.

### Skill changes and progression

- `updateCharacterSkill()` is an administrative override and may raise or lower skill.
- `recordCharacterSkillProgress()` is progression-oriented and never lowers an existing skill level.
- Skill levels are finite values from 0 to 100.
- Tier labels and teaching eligibility are derived through SkillUtils / role query statistics, not copied into the role catalogue.

### Categories

The category manager creates, renames, and deletes custom categories through RoleCommands. A category cannot be deleted while role records still reference it unless the command's reassignment/removal policy explicitly handles those references. Do not delete category keys directly from JSON without checking the role references.

## Public API map

### RoleState

Read/state surface:
- `init()`, `isInitialised()`, `subscribe()`.
- `getAllRoles()`, `getRole(id)`, `getRoleByName(name)`.
- `getRolesByCategory(categoryId)`, `getCategories()`.

State mutation methods are intended to be called by RoleCommands, not directly by UI code:
- `addRole()`, `updateRole()`, `deleteRole()`, `setRoles()`.
- `addCategory()`, `updateCategory()`, `deleteCategory()`.

### RoleQueries

- `findRoleById()`, `findRoleByName()`.
- `getRoles()`, `getRolesByCategory()`, `searchRoles()`.
- `getRoleCategoriesWithCounts()`.
- `getRoleSpecializations()`, `getAllRoleSpecializations()`.
- `getCharactersWithRoleIds()`, `getCharactersWithRole()`, `getCharactersWithRoleDetails()`.
- `getOccupiedLocationIds(getLocation)`, `getEligibleCharactersForRole(roleId, options)`.
- `getSkillLevel()`.
- `getRoleStatistics()`, `getRoleStatisticsBatch()`, `getRankSummary()`.

`getEligibleCharactersForRole()` accepts optional search/gender/location filters and a caller-supplied location resolver. It does not own location resolution itself.

### RoleCommands

Catalogue:
- `createRole(data)`, `updateRole(roleId, updates)`, `deleteRole(roleId, options)`, `setRoles(roles)`.

Categories:
- `addCategory()`, `updateCategory()`, `deleteCategory()`.

Assignments:
- `assignRoleToCharacter(characterId, roleId, options)`.
- `removeRoleFromCharacter(characterId, roleId)`.
- `bulkAssignRole(characterIds, roleId, options)`.

Skills and requirements:
- `updateCharacterSkill(characterId, roleId, skillLevel)`.
- `recordCharacterSkillProgress(characterId, roleId, skillLevel)`.
- `updateRoleSalary(roleId, newSalary, reason)`.
- `updateRoleLiteracyRequirement(roleId, requiresLiteracy, literacyLevel, reason)`.

Persistence/events:
- `persist()` flushes through `saveMasterData()`.
- `_transactionFlushEvents()` and `_transactionDiscardEvents()` coordinate queued domain events with cross-domain transactions.

Commands return structured results. Check `success` before updating the UI or starting dependent work. Bulk assignment returns `assignedCount`, `failedCount`, and per-character `errors`; partial success is possible and must be reported accurately.

## Persistence and event flow

RoleState writes updated role/category arrays back to `masterData.data` and marks the data dirty. RoleCommands is the intended mutation boundary and calls RoleState, then emits role-domain events. UI write flows call `RoleCommands.persist()` after successful commands.

When a CrossDomainTransaction is active, role events are queued. The transaction coordinator must flush the events on commit or discard them on rollback. Do not dispatch queued events manually from a modal.

A persistence failure is reported to the caller. The current in-memory mutation is not automatically rolled back solely because the save flush failed.

## Location and character selectors

- Use `openCharacterSelector()` for a single character selection.
- Keep bulk selection as an explicit multi-select workflow unless the shared selector gains a supported multi-select contract.
- Use LocationQueries / LocationHierarchy for place names, parent/child traversal, and ancestry checks.
- Do not use `buildLocationDropdown()` for a place hierarchy: it is a flat alphabetical list intended for broad filters.
- Do not save a location display label or full path as a place ID.
- Do not mutate a character's location from Role Manager. Use Character/Location movement commands.

## Safe manual JSON editing

Manual editing should be reserved for deliberate data repair or large historical imports. Export a full backup first.

The following collections are canonical:
- `masterData.data.roles`
- `masterData.data.roleCategories`
- Character-owned profession data on the relevant character records.

Example role record (illustrative only):

```json
{
  "id": "role-example",
  "name": "Blacksmith",
  "category": "crafts",
  "icon": "HAMMER",
  "specializations": ["Weapons", "Tools"],
  "notes": "",
  "genderRestriction": "both",
  "baseSalary": 12,
  "requiresLiteracy": false,
  "literacyLevel": null
}
```

Example custom category entry (illustrative only):

```json
{
  "crafts": {
    "id": "crafts",
    "name": "Crafts"
  }
}
```

JSON checklist:
1. Use double quotes around property names and string values.
2. Do not include comments, trailing commas, or JavaScript expressions.
3. Use numbers for salary and skill values, not numeric strings.
4. Keep every role/category ID unique and every role category reference valid.
5. Keep `genderRestriction` to `both`, `male`, or `female`.
6. If `requiresLiteracy` is true, use a value from `RoleConstants.REQUIRABLE_LITERACY_LEVELS`; otherwise use `null`.
7. Keep profession `id` references aligned with role IDs.
8. Do not edit character profession arrays and the role catalogue as if they were the same collection.

Do not manually change role IDs after characters, schools, institutions, settlements, or other domains have begun referencing them. Renaming a role is safer than replacing its ID. Deleting a role through RoleCommands coordinates known references and checks other domains; deleting the JSON object directly bypasses that protection.

After editing, parse the entire export with a strict JSON parser, reload Role Manager, inspect the role list and role-holder views, and check the browser console for hydration or reference errors.

## Load order and dependencies

RoleManager.html is the page-level load-order source. In the current page:
- Shared selector base and Character Selector load before Role Manager uses them.
- Character state/commands/queries load before Role queries and assignment commands.
- Role constants load before RoleState.
- RoleState loads before RoleQueries.
- CrossDomainTransaction loads before RoleCommands.
- RoleCommands loads before RoleSystem and role UI/modal consumers.
- Location state/hierarchy/queries load later in the page script list, but before a user can open the Role Manager assignment modals. The cascading bulk location picker resolves these APIs when the modal is mounted, not at script evaluation time.

If a dependency error appears, fix the script order or missing provider. Do not hide a missing required dependency with an empty fallback list.

## Developer checklist

When changing Role Manager:
- [ ] Keep role catalogue writes in RoleCommands / RoleState.
- [ ] Keep character profession writes in CharacterCommands via RoleCommands.
- [ ] Keep reads in RoleQueries and CharacterQueries.
- [ ] Keep salary, literacy, gender, and skill validation in the domain layer.
- [ ] Use the shared Character Selector for single-character selection.
- [ ] Keep multi-character bulk selection explicit and preserve partial-failure reporting.
- [ ] Use the location hierarchy for location filters; include descendants when a parent place is selected.
- [ ] Keep IDs canonical; never store display paths as references.
- [ ] Preserve custom category references when renaming/deleting categories.
- [ ] Coordinate domain events with CrossDomainTransaction.
- [ ] Update tests and this README when record shape or public behaviour changes.

## Source of truth

Start with `RoleManager.html` for script order, then:
- `role-constants.js`
- `role-state.js`
- `role-queries.js`
- `role-commands.js`
- `role-system.js`
- `role-ui-list.js`
- `modals-roles.js`
- `modals-role-select.js`

For selector behaviour, inspect:
- `js/selectors/selector-base.js`
- `js/selectors/modals-char-selector.js`
- `js/location/location-queries.js`
- `js/location/location-hierarchy.js`

This document describes the current implementation and its ownership boundaries. The command validators and executable source remain authoritative.

## Planned extension: institution employment and automated eligibility

The following capabilities are approved for design but are **not implemented yet**. Do not treat the current role or clergy fields as providing them.

### Institution-linked employment

A role may eventually be associated with a religion or another organisation, while an individual character holding that role is assigned to a specific institution/place of work. For example, a Priest role associated with Catholicism could be held by a character employed at St Mary's Church. The church assignment should support wages through the existing salary system. The religion's overall leader (for example, the Pope) remains a separate leadership relationship and is not the employer or a substitute for an individual institution assignment.

The existing institutionId on a character profession must not be repurposed: it represents where the profession was learned. The current place-of-worship headClergyId and clergy fields are character references, not full role/employment assignments. Design a general employer/institution reference that can support non-religious institutions too, with validated references and employment lifecycle/history.

### Exclusion from automated matchmaking

Add a role-level **Exclude from automated matchmaking** setting. When a character holds any role with this setting enabled, exclude them from Matchmaker candidates, surprise matches and all automatic partner-generation flows. The restriction applies only while the role is held. It must not block user-directed romance or relationship creation in Character Manager, invalidate existing relationships, or automatically end relationships when the role is acquired. Keep this policy separate from possible future rules for automated marriage or reproduction.

See [Maintenance Backlog](../../maintenance-backlog.md) (ROLE-EMP-01 and ROLE-ELIG-01) for implementation scope and acceptance criteria.
