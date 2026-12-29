# Manager shell standard

Character Manager is the visual reference for the shared manager header and top tabs. New managers and existing manager pages must replicate this structure rather than inventing another header variant. Character, Culture, Religion, Role, Household, Location, Settlement, Government, Education, Data, Diagnostics, Events, Family Tree, Matchmaker and Generic Managers follow the same two-row shell: shared navigation, title, year and theme in row one; world-data import/export and manager-specific actions in row two. Religion Manager adds Add religion in its second row. Role Manager adds Add role in its second row. Household Manager adds both Add household and Add residence in its second row. Location Manager adds Add location and Populate. Populate uses the selected location, distributes generated characters across terminal descendant locations (or places all characters in a selected terminal location), and reuses the canonical random character generator and atomic bulk creation command. Settlement Manager provides Refresh alongside world-data import/export. Government Manager uses the same shell and provides Refresh alongside world-data import/export; its tab renderer registration is checked at startup and missing renderers are reported in the content panel. Its household sidebar filters remain page-specific. The culture sidebar and editor panes also remain page-specific. Education uses the Location Manager location-tree presentation, with educational institutions rendered as terminal child entries under their assigned locations; selecting a location scopes the education tabs, while selecting an institution opens its details.

## Two-row topbar

Use one `.topbar.topbar--two-row` containing exactly two direct row wrappers:

1. `.topbar-row.topbar-row--common`: shared navigation and context controls, in this order:
   - menu toggle where the manager has a mobile sidebar;
   - back-to-dashboard link with a left-arrow icon;
   - tool title;
   - flexible spacer;
   - year control;
   - icon-only theme picker.
2. `.topbar-row.topbar-row--tools`: manager-specific actions, in this order:
   - world data import (label it explicitly, not just “Import”);
   - world data export (label it explicitly, not just “Export”);
   - Story Organiser import, using an import arrow plus book icon and an explicit Story Organiser label;
   - Story Organiser export, using an export arrow plus book icon and an explicit Story Organiser label;
   - the manager's add/create action;
   - the manager's random/generate action, using a die icon when the action is random generation.

Keep page-specific actions in the second row. Do not mix them into the common row, and do not add another spacer or action cluster that changes this order. Save status and retry controls may sit in the second row after the import/export cluster and before the primary create actions.

Use the shared classes `.topbar-row-spacer`, `.topbar-tool-actions` and `.topbar-tool-spacer` for alignment. Use inline SVG icons with `currentColor`; do not use emoji or text glyphs as substitutes for interface icons. Icon-only controls must have an accessible `aria-label` and a useful `title`. Character Manager is the canonical source for shared toolbar SVGs: copy its theme-picker icon (the palette-shaped moon with three dots), dashboard back arrow, menu icon, and world-data import/export arrows exactly. Import points upward into the application; export points downward out of it. Do not substitute a generic split-circle theme icon or reverse the arrows. Manager-specific actions may use their own appropriate icons.

On desktop, both rows are visible and the second row is separated by a subtle top border. On mobile, retain the two rows: the common row stays compact and fully visible, while the tool row scrolls horizontally if its actions do not fit. Do not collapse the two rows into one horizontally scrolling strip. The theme menu must not be clipped by the tool row. On mobile, every tool action must have an icon and its visible text label must be hidden; render compact, consistently sized square icon buttons rather than shrinking text buttons. Keep `aria-label` and `title` on every icon button. Do not leave text-only Add, Random, Import or Export actions in the mobile row. On desktop, show both icon and text label.

The shared implementation lives in `css/manager-shell.css`. Keep common geometry, spacing, responsive behaviour, buttons, theme picker and shared row layout there. A manager stylesheet may style its own action button variant, but must not redefine the common row structure or shared topbar controls.

## Top tabs

Use the same tab structure in every manager:

```html
<div class="manager-subtabs" role="tablist">
  <button class="manager-subtab" type="button" role="tab"
          aria-selected="true" data-tab="example">
    <span class="manager-subtab-icon" data-icon="EXAMPLE_ICON" aria-hidden="true"></span>
    <span class="manager-subtab-label">Example</span>
  </button>
</div>
```

Use `.manager-subtabs`, `.manager-subtab`, `.manager-subtab-icon` and `.manager-subtab-label`. Keep icon and label in separate spans. Use the existing icon registry and a valid icon key. Maintain the tab semantics and update `aria-selected` alongside the active class. On mobile, the shared shell turns the tabs into a single horizontally scrollable icon rail; preserve accessible labels and titles even when visible text is hidden.

Do not create a second tab bar, add page-specific active underlines, or override the shared tab sizing and responsive rules.

## Stylesheet ownership

- `css/themes.css`: theme palettes and semantic tokens.
- `css/manager-shell.css`: shared topbar, two-row layout, shared controls, theme picker and top tabs.
- Individual manager stylesheets: manager-specific content and components only.

Load `manager-shell.css` after page-specific stylesheets so the shared shell remains authoritative. Avoid duplicate selectors, inline styles, hard-coded theme colours and unnecessary `!important` declarations. Any exception must be documented with a concrete reason.

## Settlement Manager implementation notes

Settlement Manager uses the shared Location tree renderer exposed as `window.LocationUI.renderLocationList` from `js/location/location-ui-list.js`. Do not reference `LocationUIList`: that global is not part of the Location module's public API. The Settlement sidebar passes empty location filters explicitly so transient filters from another Location view cannot hide the hierarchy. Settlement-specific tab and modal content styling belongs in `css/settlement-manager.css`; the shared shell remains owned by `css/manager-shell.css`. Detail, role and education modal views must retain responsive styling in the Settlement stylesheet.
