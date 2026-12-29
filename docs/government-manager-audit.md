# Government Manager audit

## Scope

Reviewed `GovernmentManager.html`, the Government Manager bootstrap, all five tab renderers, the Government UI list renderer, all five Government modal modules, the page stylesheet and the shared manager shell.

## Functional review

- **Details:** edit government type/style, assign a leader, end a leader's term, and expand/collapse former leaders. Writes route through the owning Location/Government commands and persist paths.
- **Departments:** add and refresh departments; department cards support view, edit and delete. Department positions support add, edit and delete. Assignment actions are delegated to the Government UI renderer and its modal helpers.
- **History:** add a leader, end a leader's term, refresh history, and expand/collapse former leaders. Retroactive leader behaviour is explicitly explained in the modal copy because the current command ends the active leader when a past leader is recorded.
- **Civil Laws:** add, edit, delete and refresh. Delete uses a confirmation dialog. Law severity colour now uses semantic CSS classes rather than a dynamic inline style.
- **Economy:** edit and refresh. Editable fields are limited to those backed by canonical settlement commands; derived prosperity, crime, literacy, employment and population values remain read-only.

Reviewed the Government type, department, position, assignment and economy modal modules. Modal entry points and confirm/confirmation paths were present in source. The UI list renderer's department, position and assignment buttons were checked against their delegated handlers. Department, position and assignment cards also expose keyboard activation when a selection callback is provided.

## Fixes made

- Removed legacy Government page rules for the shared topbar, year control, theme picker, burger button and tab strip. Those components are now owned by `css/manager-shell.css` only.
- Hardened Refresh. It now checks the storage loader's result and reports a failure instead of displaying a false success toast when the world data could not be reloaded.
- Replaced inline startup-error colours with the `.gov-startup-error` class.
- Replaced civil-law severity inline colour with `.law-severity--minor`, `.law-severity--major` and `.law-severity--mortal`.
- Removed dynamic inline styles from department, position, assignment and candidate list markup and moved the presentation into `css/government-manager.css`.
- Added keyboard activation and visible focus styling to selectable department, position and assignment cards.
- Fixed duplicate `class` attributes on department, position, assignment and candidate controls. Browsers ignore later duplicate class attributes, which meant the extracted styling classes were silently discarded.
- Added narrow-screen layout rules for the Government statistics grids and action rows.

## Static verification

The following source checks passed:

- All five tab scripts were loaded and all five renderers registered.
- Bootstrap expected-tab registration checks were present.
- Tab selection synchronised active classes, `aria-selected` and keyboard tab indices.
- Import, export, refresh, year, theme and mobile-sidebar controls had wiring.
- Refresh checked the storage result before reporting success.
- All five modal modules were loaded and contained confirm or confirmation-dialog paths.
- No duplicate static HTML IDs or duplicate script paths.
- No inline style tags or style attributes in the shell.
- No inline style attributes or duplicate class attributes remained in the Government UI list renderer.
- Government page CSS no longer overrode shared shell selectors and loaded before the shared shell stylesheet.
- Responsive content rules and startup error styling were present.

## Verification limits

This was a source-level audit, not a live browser click-through. I could verify the wiring and modal code paths, but not execute every action against a real world dataset, confirm browser modal interactions, or inspect rendered layouts at mobile and desktop sizes. Those require running the app in a browser with representative Government, settlement, department, position and character data.


## Follow-up audit: styling and tab registration

The previous stylesheet extraction was incomplete. Although the legacy inline styles had been converted to numbered utility classes, those classes retained many extremely small font sizes and the page stylesheet did not provide a coherent component layer for the actual Details, History and Civil Laws markup. This made the manager appear largely unstyled and left important text difficult to read.

Follow-up changes:
- Added a Government component styling layer scoped to `#panelContent`, with consistent body typography, readable form controls, cards, statistics, section headers, badges, action rows, modal form fields and responsive layouts.
- Replaced the tiny utility-class typography within the content panel with readable defaults while preserving subdued metadata treatment.
- Added component styling for Details, History, Civil Laws, department/position/assignment cards and empty states.
- Added an early script-error capture listener before the five Government tab modules load.
- Expanded the bootstrap's missing-renderer error panel to show captured script exceptions, missing tab IDs and the list of registered tabs. This replaces the generic "tab not loaded" message with evidence of the actual failed script/dependency when the page is opened.

## Follow-up static checks

- The HTML installs the error listener before the first Government tab script.
- The bootstrap reads captured errors and reports the missing and registered tab IDs.
- The stylesheet contains component-level styling for Details, History and Civil Laws, plus responsive rules and a styled registration-error panel.
- The five expected tab IDs and their matching script registrations remain unchanged.

These changes improve the diagnosis path, but the actual browser-side exception still needs to be observed in the running page. No browser runtime or live world data was available in this audit, so the five tab registrations have not been claimed as runtime-verified.
