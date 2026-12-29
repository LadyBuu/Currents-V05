# Religion Manager audit

Date: 2026-12-29

## Scope

Reviewed the Religion Manager page, shared tab routing, all five religion tab renderers, religion domain modules, modal API, page stylesheet, and cross-domain startup/import paths.

## Fixes made

- Merged duplicate HTML `class` attributes in generated religion modal markup. The browser had ignored the later attribute, preventing intended form and button classes from being applied.
- Changed the import bootstrap sequence to initialise Location before Religion, matching normal page startup and ensuring location data is hydrated before religion indexes and worship-place references are rebuilt.
- Replaced the remaining inline styles in the religion-location association modal with page stylesheet classes and responsive rules.
- Changed the import error message so failures during installation or rehydration are not incorrectly reported as JSON parsing errors.
- Added explicit feedback when saving a changed year returns `false`, rather than silently presenting the change as saved.

## Static verification

- All five tabs have matching tab buttons, panes, and renderer registrations: Details, Gods, Laws, Places, Followers.
- The Religion tab scope is configured before the TabManager click router is initialised.
- Religion domain scripts load in dependency order; Location bootstrap runs before Religion bootstrap during normal startup and after imports.
- The page includes the shared TabManager, shared modal primitives, character selector, Location subsystem, and required Religion modules.
- Static HTML IDs are unique.
- Tab action attributes have corresponding delegated action handlers.
- Tab modal references resolve to Religion modal exports or the shared modal/character-selector primitives.
- Tab command references resolve to ReligionCommands exports, including law-enum introspection.
- Duplicate class attributes in generated religion modal markup: 0.
- Inline style attributes in religion modal markup: 0.
- Religion stylesheet braces are balanced; it contains no shared topbar or manager-tab selectors, so shared shell ownership is preserved.
- Page stylesheet loads before `manager-shell.css`.
- Responsive rules remain present for small screens.

## Runtime limitation

This was a source and integration audit, not a live browser test. No browser session or representative world dataset was available, so modal click-through, real persistence, import/export round trips, and visual behaviour at actual viewport sizes remain unverified. The static checks do not replace those runtime tests.
