# Government Module

**Location:** `js/government/`

This README describes the Government domain as implemented in the current source. Use executable code as the final authority for field allowlists, validation, and side effects. `government-docs.txt` remains a deep historical/design reference, but it is large and may describe older implementation details; check the current files before relying on an old example.

## What Government owns

Government manages:
- Government-type definitions and their allowed-rank policies.
- Government departments and their jurisdiction roots.
- Department and position hierarchies.
- Character appointments to department positions, including assignment history.
- Government-specific history events.
- Government salary calculations and department budget/economy summaries.
- Government Manager UI state and presentation projections.

Government integrates with, but does not own:
- **Characters:** identity, age, status, gender, ranks, professions, and skill facts come from Character/Role/Rank domains.
- **Locations:** place records, parent-child hierarchy, government assignment to places, and place-level leaders are owned by Location.
- **Settlements and economy:** government budget and revenue calculations query Settlement and Industry data.
- **Storage:** canonical records live in `masterData.data`; Government state is a runtime index over those records.

Do not duplicate character or location records inside Government. Store references by ID and use the owning domain's commands for cross-domain changes.

## Files and responsibilities

| File | Responsibility |
|---|---|
| `government-constants.js` | Domain vocabulary, defaults, limits, event names, error codes, and field allowlists. |
| `government-rules.js` | Pure validation, eligibility, assignment planning, and candidate scoring policy. |
| `government-state.js` | Hydrates canonical data, maintains indexes, exposes cloned reads and guarded internal mutations, and validates integrity. |
| `government-queries.js` | Semantic reads: departments by jurisdiction, positions, assignments, qualified candidates, succession, government types, and history. |
| `government-commands.js` | Write boundary for departments, positions, appointments, government types, place leadership/government delegation, and persistence. |
| `government-economy.js` | Salary calculation, budget allocation, and economic summary calculations. |
| `government-system.js` | Higher-level composition/facade for Government operations. |
| `government-assignment.js` | Assignment/candidate policy helper functions. Check current callers before adding new dependencies. |
| `government-office-release.js` | Office-release and appointment cleanup integration. |
| `government-laws.js` | Government law/policy helpers. |
| `government-view-models.js` | Converts query/domain results into presentation-ready data. |
| `government-ui-list.js` | Renders reusable lists, candidate rows, and UI fragments. |
| `government-ui-state.js` | Selected location and active-tab state for Government Manager. |
| `government-bootstrap.js` | Verifies dependencies and canonical data, hydrates state, runs integrity diagnostics, and exposes the `Government` facade. |
| `modals-government.js` | Government-type create/edit/delete and assigning a government type to a place. |
| `modals-government-departments.js` | Department create/edit/delete/details and department export. |
| `modals-government-positions.js` | Position create/edit/delete/details and single-character appointment. |
| `modals-government-assign.js` | Bulk assignment from qualified candidates, assignment history, succession planning, and statistics. |
| `modals-government-economy.js` | Budget, tax, financial summary, and efficiency modals. |
| `settlement-law-formatters.js` | Formatting helpers shared with settlement law displays. |

The Government Manager page shell and tab controllers live outside this directory:
- `js/tabs/government-manager-bootstrap.js`
- `js/tabs/government-departments-tab.js`
- `js/tabs/government-details-tab.js`
- `js/tabs/government-economy-tab.js`
- `js/tabs/government-civil-laws-tab.js`
- `js/tabs/government-history-tab.js`
- `js/tabs/government-type-manager-tab.js`

The page shell uses the shared Location UI for its location sidebar. Do not add a second location tree or a private navigation implementation.

## Canonical storage

Government canonical arrays are stored under:

```js
masterData.data.governmentDepartments
masterData.data.governmentTypes
masterData.data.governmentHistory
```

- `governmentDepartments` stores departments, their positions, and appointment records.
- `governmentTypes` stores reusable government-type definitions.
- `governmentHistory` stores Government-specific history events.
- Place-level government type and leader data are stored by the Location domain, not duplicated in the Government arrays.
- `GovernmentState` hydrates and indexes the canonical arrays. Its maps and indexes are derived runtime structures and must never be edited directly.
- `GovernmentCommands` applies validated mutations. `GovernmentCommands.persist()` delegates to `saveMasterData()`.

Bootstrap checks that `masterData.data` exists and that the three canonical Government arrays are arrays when present. It hydrates state and runs `GovernmentState.validateIntegrity()` as a warn-only diagnostic. It exposes `window.Government` with constants, state, rules, queries, commands, and economy.

## Department and jurisdiction model

A department record is created with these core fields:

- `id`: stable generated department ID.
- `name`, `description`.
- `locationId`: the jurisdiction root place ID.
- `parentDepartmentId`: another department ID or `null`.
- `positions`: positions belonging to the department.
- `assignments`: appointment records belonging to the department.
- `isDeprecated`, `createdAt`, `updatedAt`.

A department's `locationId` is not merely its headquarters. It is the root of the jurisdiction the department serves. Queries for departments at a place walk that place's validated ancestor chain and include departments assigned at each ancestor. This is how a country-level ministry can appear for a town within that country.

Do not overload `locationId` to represent a headquarters. The current model treats it as jurisdiction root; a separate headquarters field would require its own validation, indexes, queries, UI, and location-deletion lifecycle.

Departments can form their own parent-child hierarchy using `parentDepartmentId`. This is independent of the location hierarchy:
- Location hierarchy determines geographic jurisdiction.
- Department hierarchy determines organisational reporting lines.

## Location hierarchy in the UI

Department creation and editing must use the parent-to-child location cascade, not a flat list of every place.

The cascade in `modals-government-departments.js` follows the same pattern as Education Manager:
1. The first selector contains only root places (places without a parent).
2. Selecting a place reveals only its direct children.
3. Selecting a child reveals only that child's children.
4. Changing an earlier selection discards every selection beneath it.
5. The value submitted to `GovernmentCommands` is the deepest selected place ID.
6. When editing, the existing `locationId` is expanded into its parent path so the existing jurisdiction is visibly selected.

The department command layer validates that the selected location exists through `LocationQueries.getPlaceSummary()`. Do not add pseudo-values such as `all` or `unknown` to this selector: they are not valid jurisdiction roots.

Other Government location interactions are not free-form location dropdowns:
- Government Manager's sidebar delegates to shared `LocationUI.renderLocationList()`.
- Assigning a government type is initiated from a specific place's details/context.
- Assigning a place leader is initiated from that place's details/context.
- Economy tabs receive the already-selected `locationId` from Government Manager context.

If a new modal needs a location selector, use the same cascading parent-child pattern and store the real place ID. Do not use the generic flat `buildLocationDropdown()` helper for a hierarchy-sensitive choice.

## Government types

A government-type record is created with:
- `id`: stable generated type ID.
- `name`, `description`.
- `allowedRankIds`: array of rank IDs permitted for the location's leader under this government type.
- `icon`: display icon value.

An empty `allowedRankIds` array means no rank restriction is applied. When a government type's allowed ranks are edited, the command layer checks places currently using that type and prevents a change that would make an existing leader invalid. Deleting a type is also blocked while places still use it.

Government type definitions are not themselves a government assigned to a particular place. Place-level assignment is delegated to Location commands through `GovernmentCommands`.

## Positions and appointments

A position belongs to one department. Its current core fields include:
- `id`, `name`, `description`.
- `priority`.
- `parentPositionId` for the position hierarchy.
- `requiredRoleId`, `minSkillLevel`.
- `genderRestriction`.
- `requiredRankId`.
- `minExperience`.
- `salaryOverrides`.

The exact accepted values and defaults are in `government-constants.js` and `government-rules.js`. Position creation/update also validates required Role and Rank references.

An appointment record includes:
- `id`, `positionId`.
- `characterId`, `characterName` snapshot.
- `startYear`, `endYear`, `endReason`.
- `title`, `notes`.
- `roleIdAtAssignment`, `skillLevelAtAssignment` snapshots.

Appointments are historical records. Ending an appointment should set its end information through the command layer rather than deleting the record. The command layer checks duplicate active appointments and character eligibility, and can add a required profession through Character commands when the assignment policy permits it.

Place-level leaders are a separate Location-owned concept. Government's leader commands delegate to Location commands and also record Government history. Do not confuse a place leader with a department position-holder.

## Character selectors

All direct character-picking flows use the shared `window.openCharacterSelector` component:
- Assigning a character to a Government Manager place-leader role.
- Assigning a character to a department position.

The position modal has a small adapter around the shared selector. The place-leader tab calls the shared selector directly. Keep both routed through the common selector; do not introduce native character `<select>` elements, browser prompts, or a Government-specific character picker.

The bulk-assignment modal is intentionally different. It requests a list from `GovernmentQueries.getQualifiedCandidates()`, displays that already-filtered list, and provides checkboxes plus Select All/Select None. It is a multi-select of qualified candidates, not a general character search/picker. Preserve this distinction: replacing it with a generic selector would bypass the position's role, skill, rank, gender, experience, duplicate-assignment, and deceased-character filtering.

Succession-plan and history views display character projections; they do not choose a new character and therefore do not need a selector.

Character identity and status remain Character-domain data. Government stores character IDs and a limited name/qualification snapshot for historical presentation.

## Candidate eligibility and succession

The query layer builds qualified candidate projections using Character facts and Government position requirements. It excludes deceased characters and characters already actively assigned to the position, then checks the position's required role, skill, rank, gender, and experience constraints.

Candidate scores and readiness labels are policy outputs from `GovernmentRules`. The bulk-assignment UI should not reimplement this filtering. Use the query result.

Succession planning is a read/analysis workflow. It identifies the current holder and ranked candidates; it does not automatically appoint a successor unless the user performs an explicit assignment.

## Economy and annual values

`GovernmentEconomy` contains salary and budget calculations. Government economy UI obtains the selected place's context and combines Government department/position data with Settlement and Industry summaries.

Use the economy module and query APIs instead of calculating salary or tax values inside a modal or tab. When adding a new financial operation, establish which domain owns the underlying value before writing it:
- Government owns its salary policy and Government budget calculations.
- Settlement owns settlement-level budget/prosperity data.
- Industry owns enterprise financial records and enterprise tax-base facts.

## Government Manager UI

The Manager is location-scoped:
- The shared Location UI provides the location tree.
- `GovernmentUIState` tracks the selected location and active tab.
- The bootstrap builds a context object for the active tab and re-renders it when location, year, or underlying data changes.
- Tab renderers receive the selected `locationId` and should not maintain a second independent selected-location state.

The page shell is outside `js/government/`. When changing a tab or navigation flow, inspect the corresponding `js/tabs/government-*.js` file as well as the domain modal/query file.

## Public API map

Use the narrowest public API that matches the operation:

| Need | API |
|---|---|
| Initialise/reinitialise | `GovernmentBootstrap.init()`, `GovernmentBootstrap.reinit()` |
| Read departments/positions/assignments | `GovernmentQueries` |
| Read departments by geographic jurisdiction | `GovernmentQueries.getDepartmentsByLocation(locationId)` |
| Read qualified candidates/succession | `GovernmentQueries.getQualifiedCandidates()`, `getSuccessionPlan()` |
| Create/update/delete departments | `GovernmentCommands` |
| Create/update/delete positions | `GovernmentCommands` |
| Assign/end appointments | `GovernmentCommands.assignCharacterToPosition()`, `endAssignment()` |
| Assign/end place leader | `GovernmentCommands.assignLeader()`, `endLeaderTerm()` |
| Manage government-type definitions | `GovernmentCommands` |
| Assign a government type to a place | `GovernmentCommands.assignGovernmentToPlace()` |
| Calculate salaries/budget | `GovernmentEconomy` |
| Prepare UI projections | `GovernmentViewModels` |
| Render candidate/list fragments | `GovernmentUI` |
| Persist canonical data | `GovernmentCommands.persist()` |

Inspect the exported object at the bottom of the relevant file for exact method names and argument shapes before adding a caller.

## Safe manual JSON editing

Manual JSON editing is a recovery/maintenance path. Prefer the UI and command layer because commands validate references and keep indexes/history consistent.

### Before editing

1. Export or otherwise back up the complete project data.
2. Work on a copy.
3. Identify the canonical record in the correct array under `masterData.data`.
4. Check every referenced department, position, character, rank, role, and place ID.
5. Read the relevant field allowlist in `government-constants.js`, validation in `government-rules.js`, and mutation in `government-commands.js`.
6. Do not edit runtime maps, indexes, or cloned query results.

### JSON validity

- Use double quotes around property names and string values.
- Do not leave trailing commas.
- Use `null` for an explicitly empty reference, not the strings `"null"` or `"undefined"`.
- Use numbers for years, priorities, and numeric levels.
- IDs must be unique within their expected domain.
- Every referenced ID must exist in its owning domain.
- Preserve arrays and object shapes expected by the current command/state code.

### Illustrative department shape

This is a structural illustration, not a complete import template. Inspect current source and a real record before inserting it:

```json
{
  "id": "govdept-example",
  "name": "Ministry of Education",
  "description": "",
  "locationId": "place-example",
  "parentDepartmentId": null,
  "positions": [],
  "assignments": [],
  "isDeprecated": false,
  "createdAt": 100,
  "updatedAt": 100
}
```

### Illustrative government type shape

```json
{
  "id": "govtype-example",
  "name": "Constitutional Monarchy",
  "description": "",
  "allowedRankIds": [],
  "icon": ""
}
```

### Repairing a department location

- `locationId` must be a real place ID, not a display name or a hierarchy string.
- Choose the intended jurisdiction root, not necessarily the place where an office building is located.
- If the department should serve a broader area, select the appropriate ancestor place.
- Use the UI/command path so the command can verify the place reference.
- Do not create a fake `all` or `unknown` location ID.

### Repairing appointments

Do not guess the assignment schema or edit the character's profession data directly. Government appointments and Character professions are related but separately owned. Use the Government command for appointment history and Character commands for profession/rank changes. Keep ended assignments as history unless permanent deletion is explicitly intended and supported by the domain.

### Validate after manual edits

1. Parse the edited JSON with a strict JSON parser.
2. Reload the project so Government bootstrap rehydrates the canonical arrays.
3. Check console warnings from `GovernmentState.validateIntegrity()`.
4. Open the affected department, position, appointment, or government type.
5. Verify the referenced place, character, role, and rank still exist.
6. Run the relevant project tests before committing the data repair.

A syntax-only Node check for a standalone JSON file:

```sh
node -e "JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')); console.log('Valid JSON')" path/to/file.json
```

This checks JSON syntax only. It does not validate domain references, jurisdiction logic, or appointment eligibility.

## Troubleshooting

**A department is missing for a place**
- Check the department's `locationId` and the selected place's parent chain.
- Check that the place hierarchy is valid and every parent exists.
- Use `getDepartmentsByLocation()` for jurisdiction-aware reads; an exact-location query is not equivalent.

**A department location dropdown shows unrelated places**
- It must use the cascade in `modals-government-departments.js`.
- Check each place's `parentId`.
- Do not restore the flat `buildLocationDropdown()` helper for jurisdiction selection.

**A character cannot be assigned**
- Check the shared character selector filters.
- Check the position's required role, skill, rank, gender, and experience.
- Check whether the character is deceased or already actively assigned.
- Read the command's returned reason; do not bypass the command with a direct JSON edit.

**A government type cannot be deleted or its rank policy cannot be changed**
- Check places currently using that type and their current leaders.
- The command layer deliberately prevents invalidating a current leader's allowed-rank status.

**A save fails**
- The in-memory command may have succeeded while `saveMasterData()` failed. Verify the current state before retrying a non-idempotent operation.
- Persist through `GovernmentCommands.persist()`; do not save directly from a modal.

## Developer checklist

When changing Government:
- [ ] Keep validation and policy in `GovernmentRules`.
- [ ] Keep canonical mutations in `GovernmentCommands`.
- [ ] Keep reads in `GovernmentQueries`.
- [ ] Keep runtime indexes in `GovernmentState`.
- [ ] Use Location commands for place-owned leader/government fields.
- [ ] Use the shared location hierarchy for department jurisdiction selection.
- [ ] Use the common character selector for direct character picking.
- [ ] Preserve the qualified-candidate bulk assignment flow.
- [ ] Keep historical appointments and leadership history intact.
- [ ] Persist through the relevant command API.
- [ ] Update tests and this README when public behaviour or data shape changes.

## Source of truth

For exact behaviour and accepted fields, use the current executable files in this directory, especially:
- `government-constants.js`
- `government-rules.js`
- `government-state.js`
- `government-queries.js`
- `government-commands.js`
- `government-bootstrap.js`
- `modals-government-departments.js`
- `modals-government-positions.js`
- `modals-government-assign.js`

This README is an operating guide. It does not override the code's validation, ownership boundaries, or persistence contracts.


## Mobile navigation

Government Manager uses the shared Location sidebar inside an off-canvas mobile drawer. The burger opens it, the backdrop and Escape close it, and selecting a place closes it. The sidebar and burger expose their expanded/hidden state through ARIA attributes. Keep the drawer CSS in `GovernmentManager.html` and the interaction wiring in `js/tabs/government-manager-bootstrap.js` in sync.


## Manager shell and tab switching

The Government Manager follows the shared manager header: Dashboard, manager title, year control, full-world Import/Export, and Theme. The refresh button is intentionally omitted; use the browser refresh command. Tabs remain in one horizontal rail, with compact icon-only controls on narrow screens.

The selected Location is view state. Switching between Government tabs must preserve it. The bootstrap validates that all five tab renderers have registered, the tab strip has a local delegated handler, and the context builder recovers a valid initial place if stale view state is empty. If a new tab is added, update KNOWN_TAB_IDS, TAB_META, the pane builder, its renderer registration, and the Government browser regression test together.


## Manager shell consistency update

Government Manager uses the shared manager header sizing, dashboard control, year control, import/export buttons, theme control, and horizontally scrollable tab rail. On narrow screens the tab rail switches to icon-only controls while retaining accessible labels. Tab renderer registration and selected-location recovery are validated by the Government Manager bootstrap.


## Government Manager styling

The page-specific stylesheet is `css/government-manager.css`. It owns
Government Manager content components, lists, history, offices, departments,
laws and economy panels. Shared theme tokens and controls come from
`themes.css` and `common.css`.

The responsive topbar and tab rail are owned by `css/manager-shell.css`,
loaded after the page stylesheet in the document head. The manager page no
longer carries separate shell override blocks. Keep new Government-specific
visual rules in `government-manager.css` and do not duplicate shared shell
rules there.
