# Culture Manager audit

## Scope

Reviewed the Culture Manager page, shared shell integration, domain bootstrap, culture state/queries/commands/validation/generation/view models, list rendering, modals, and all five editor tabs:

- Details
- Appearance
- Mythology
- Characters
- Names

Also reviewed the page and shared shell stylesheets and the existing Culture Manager regression tests.

## Findings and changes

1. **Duplicate theme label ID** — the page contained two elements with the ID `themeName`. Removed the redundant element so the theme bootstrap resolves one unambiguous target.
2. **Incorrect mobile layout test source** — the mobile test attempted to read an inline `<style>` block even though the page uses external stylesheets. Reworked it to read `css/culture-manager.css` and `css/manager-shell.css`, and updated its assertions to match the actual shared tab rail, sidebar, form and modal rules.
3. **Import rehydration order** — imports previously reinitialised Culture before Religion and Location. Culture queries and view models depend on those domains, so import now uses the same Rank → Religion → Location → Culture order as normal startup.
4. **Import failure reporting** — domain bootstrap failures are collected and reported after a successful storage write. The catch message now says `Import failed`, rather than incorrectly labelling every post-parse error as invalid JSON.
5. **Regression coverage** — added Culture Manager contract tests for unique IDs, matching tabs/panes, editor-tab script order and registration, topbar/search wiring, command persistence, cross-domain search, bootstrap hydration and import dependency order.

## Static verification

The following source checks passed:

- 134 local script references resolved; no duplicate script paths.
- Static HTML IDs were unique.
- Five tab buttons matched five tab panes.
- All four specialist editor tabs loaded after the editor registry and registered under the expected IDs.
- Create, import, export, year, theme and sidebar-search controls were present and wired.
- Culture update/persist APIs and location/religion search dependencies were present.
- Culture bootstrap dependency verification and state hydration were present.
- Page CSS loaded before shared shell CSS; both stylesheets had balanced braces.
- Mobile tab scrolling, icon-only labels, sidebar behaviour, form typography and modal typography rules were present.
- Import bootstrap order and failure reporting were verified.

## Runtime limitation

No live browser session or representative world dataset was available for this audit. The checks above validate source contracts and wiring; they do not prove visual rendering, modal interactions, import/export round trips, or persistence against a real dataset. GitHub Actions did not return a workflow run for the audit commits, so the Node and Playwright suites have not been claimed as executed.
