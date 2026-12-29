# Location Manager implementation and audit

## Population generation

The Location Manager toolbar includes **Populate**, enabled only after a location is selected. The modal accepts a minimum and maximum character count (1–500) and lists the destination locations.

- A selected location with descendants distributes the batch across its terminal descendant locations.
- A selected terminal location receives the entire batch.
- The total is random within the chosen inclusive range.
- Characters are distributed as evenly as possible, with the remainder assigned after the destination order is shuffled.
- Each character is generated through `generateRandomCharacterData({ countryId: destination.id })`, preserving the canonical generator's location-based birthplace, culture, naming and religion behaviour. Culture read indexes are rehydrated immediately before generation because Location Manager loads the culture domain without its UI bootstrap.
- The complete batch is inserted through `CharacterCreationCommands.bulkCreateCharacters`, which uses the existing atomic cross-domain creation transaction and persists once.
- A failed generation or failed batch does not report partial success. On success, the Location Manager refreshes and a per-destination count is shown.

The action belongs in Location Manager because it operates on the complete location hierarchy, including empty locations. Settlement Manager remains a view of populated locations and does not own this action.

## Source-level audit

Reviewed the Location Manager shell, bootstrap, all five tab renderers, location modals, movement modals, location bootstrap and page stylesheet.

- Shell actions: dashboard, year control, theme picker, world import/export, Add location and Populate.
- Sidebar: expand/collapse, select location, mobile open/close and overlay close.
- Tabs: Details, Hierarchy, Population, Movement and Leadership; each renderer registers with TabManager.
- Detail actions: Edit and Delete route to the location modal API.
- Hierarchy actions: navigation buttons route to the selected location.
- Population action: Move residents routes to the bulk-move modal.
- Leadership actions: Assign leader uses the character selector; End term uses the leadership command and persistence path.
- Location modal API: Add, Edit, Delete, View hierarchy, Add/Edit/Delete location type. All seven modal opens have confirm callbacks.
- Movement modal API: Move character, Bulk move, Edit move and Move history. All four modal opens have confirm callbacks.
- Population modal: validated min/max, terminal destination resolution, canonical generator, atomic bulk creation and responsive styling.
- Removed bootstrap error colour inline styles and moved them to the page stylesheet. The two remaining inline style values in movement modals are calculated indentation for nested location options.

## Verification limits

Static source checks passed for toolbar wiring, script dependency order, modal confirm callback coverage, duplicate HTML IDs, population styles and shared-shell stylesheet order. This was not a live browser click-through: modal rendering, real data generation and mobile visual behaviour still require running the app in a browser with a populated world dataset.
