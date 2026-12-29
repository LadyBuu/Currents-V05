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
  Selecting a parent location includes its descendants. Each tab owns its
  location scope; there is no manager-wide location sidebar.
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


### Newborn culture, names and religion

For an ordinary birth, the child inherits the mother's culture, falling back to the father's. Culture determines the generated given name. The culture's Surname Rules setting controls family surname inheritance: Family surname can select the father, mother or both. Without a configured surname rule, the child inherits the mother's surname, falling back to the father's. A random surname is used only when the culture's rule type is explicitly set to Random surname from pool.

Religion follows the same maternal-first rule: inherit the mother's
`religionId`, falling back to the father's when the mother has none.
The religion is assigned through the religion command layer so the child's
religious history is recorded, rather than merely copying a field.

For surrogacy, cultural identity and religion come from the intended
parent(s), not automatically from the surrogate. Surname rules are evaluated
against the intended parents and their assigned parent roles. The surrogate
supplies gestational/birthplace context, not the child's surname by default.

To configure inheritance, open Culture Manager, edit the culture, then open
**Names → Surname Rules**. Choose **Family surname (inherited)** and set
**Surname Source** to Father, Mother or Both parents. The configured rule is
applied to the actual parent pair at birth, even when the rule is stored on
the mother's culture but selects the father's surname.


## Adoption records: biological parent correction

Each adoption/guardianship/foster-care row has a **Bio parents** action. It opens
the Set Birth Parents workflow for the adoptee, prefilled with recorded
biological parents. The adoption groups are independently collapsible and
remember their state per location. The new-placement picker uses an age-sorted
orphan list and a separate prospective-parent list, rather than gender columns.
The selected child and selected adopter(s) are independent: changing either
column preserves the selection in the other, and the floating Match / Unselect
bar reflects the current pair of choices.

When biological parents are assigned, the child's birthplace is refreshed from
the mother's location at the child's birth year when a historical location can
be resolved. This is separate from the child's current residence.

## Events Hub presentation

The Events Hub visual system is maintained in `css/events.css`, loaded after
the shared theme and common styles. `EventsManager.html` contains no inline
style blocks. The shared `css/manager-shell.css` is loaded immediately after
`events.css` in the document head, so its responsive header and tab-rail
rules are applied consistently without a late stylesheet at the bottom of
the page. Page-specific layout and tab styling remain in `events.css`.

Individual tab modules contain markup and behaviour, not injected style
blocks. Keep page-specific selectors in `events.css`, use theme tokens for
colours, borders, radii and shadows, and avoid adding new inline overrides.
Responsive declarations that intentionally refine a base selector should
remain grouped with the relevant component or breakpoint rather than being
scattered into another style block.

### Events Hub styling and roster behaviour

The Events Hub stylesheet has been rebuilt as a single page stylesheet.
`css/events.css` owns the compact page layout, filter controls and facet
presentation. `css/manager-shell.css` is loaded afterwards and is reserved for
shared responsive shell behaviour. Tab modules must not inject CSS or append
late override blocks.

The shared `[hidden]` rule is intentional: filter bodies and adoption group
bodies use the native `hidden` attribute, which must override their grid/flex
display declarations. Filter controls are arranged in a compact responsive
grid, with search given the available width.

The Deaths tab opens on the world-wide character roster. Use its explicit
location filter when a narrower roster is wanted. Status and cause filters are
applied to the roster, and deceased characters remain visible with their
deceased status rather than being silently discarded.

### Adoption matching workspace

The Events Hub has no location sidebar. Each facet owns its own location
filter, and the manager context starts world-wide.

The Adoption tab's new-placement workspace uses two side-by-side columns.
The left column lists living people without recorded parents, oldest first,
with a gender symbol beside each name. The right column lists different-sex
couples first, same-sex/other couples second, and singles last; each group is
ordered by the oldest participant's age. Both columns scroll independently.

Selecting a child and one or two prospective parents opens a floating Match
bar with an explicit Unselect action. Match asks for the intended record type:
legal adoption, biological parent match, foster care, or guardianship.
Biological parent matching opens the Birth Parents editor. When a biological
parent is added through that workflow, the parent edge is dated to the child's
birth year (falling back to the current year only when the child's birth year
is unavailable). The editor also refreshes birthplace from the mother's
historical location at the child's birth year.

Prospective couple cards show the relationship start year when recorded and,
once a child is selected, each prospective parent's age at the child's birth.
Existing adoption rows render participant names as strong, explicitly visible
text; the view model falls back to the character's full name and then a useful
ID label if a summary is incomplete.


## Surrogacy matching workspace

The Surrogacy tab separates the participant picker into four groups: female
same-sex couples, male same-sex couples, single females and single males.
Selections are made with checkboxes and managed through a floating Match /
Unselect bar. One female couple plus one male couple uses the existing
reciprocal surrogacy command and records both arrangements. A single couple
opens the ordinary arrangement workflow with both intended parents preselected;
a couple plus one individual preselects that person as the surrogate (female)
or sperm donor (male). One individual opens a single-parent arrangement, while
two individuals open the arrangement workflow with the second person as the
intended partner. The arrangement modal remains responsible for confirming
surrogate, donor, type, child count and birth year.
