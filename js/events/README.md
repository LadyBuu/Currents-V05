# Events Hub

The Events Hub page shell is `EventsManager.html`. Shared event queries,
view models and list rendering live in `js/events/`; individual tabs are
registered from `js/tabs/events-*-tab.js`.

## Births tab

The tab is registered internally as `stork` and implemented in
`js/tabs/events-stork-tab.js`. It displays living women in active committed
relationships with living men, grouped by male partner. Couple rows can show
existing shared biological children, pregnancy information and fertility
estimates.

The tab reads relationship data from `RomanceQueries`, family links from
`FamilyQueries`, pregnancy records from `ChildrenQueries`, and character
summaries from `CharacterQueries`. Birth actions open the batch-birth and
surprise-birth modals in `js/character/modals-children-birth.js`.

### Filters

- Search matches either partner's name.
- Fertile limits the list to women within the configured fertility age window.
- Childless Only limits the list to couples with no existing shared biological
  children.
- Location uses the shared hierarchical location dropdown. Leave it on
  **All locations** for the whole world, or select a country/region/settlement.
  Selecting a parent location includes its descendants. The separate
  **Include all locations** checkbox controls whether the sidebar scope is
  applied when no explicit dropdown location is selected.
- Sort orders grouped results by rank, name or number of children.

There is deliberately **no child-capacity filter**. A couple is not removed
from the Births tab because it has already had an estimated number of children.

### Estimates are not limits

`ChildrenRules.calculateExpectedChildren()` provides a rough descriptive
estimate based on remaining fertile years and a fertility modifier. It is not
a maximum family size, a biological rule or a permission check. The previous
hard ceiling of eight estimated children has been removed.

`ChildrenCommands.recordPregnancyAttempts()` runs attempts across the supplied
year range. It no longer applies an implicit default limit of eight children.
A caller can still pass `maxChildren` when it deliberately wants a bounded
batch, but ordinary use continues through the year range (subject to the
mother remaining alive and configured spacing between attempts).

Actual birth outcomes are governed by pregnancy and birth rules, not by the
estimate shown in the Events Hub. Existing children do not prevent further
births. The separate Childless Only display filter is optional and affects
visibility only; it does not prevent a birth from being recorded.

## Related files

- `EventsManager.html`: page shell, shared styles and script load order.
- `js/events/events-constants.js`: tab definitions and filter defaults.
- `js/events/events-queries.js`: event-facing read models, including fertile
  couple discovery for Births.
- `js/events/events-view-models.js`: display models for couple and child rows.
- `js/events/events-ui-list.js`: shared tab body and list rendering.
- `js/tabs/events-stork-tab.js`: Births rendering, filters and actions.
- `js/character/children-rules.js`: fertility and pregnancy policy.
- `js/character/children-commands.js`: commands that record births and
  pregnancy attempts.
- `js/character/modals-children-birth.js`: batch and surprise birth workflows.


Newborn naming: `ChildrenCommands.recordBirth` uses the mother's
`cultureId`, falling back to the father's when the mother has none. It
uses `NameQueries.getRandomName(cultureId, gender)` and
`getRandomSurname(cultureId)` when that culture has configured name
lists. Explicit names or surnames supplied by the caller take priority;
missing name-list data falls back to the existing generic name and
maternal surname. The child's `cultureId` is set to the resolved naming
culture.
