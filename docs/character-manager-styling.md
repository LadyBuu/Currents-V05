# Character Manager styling contract

Character Manager is the reference implementation for the visual structure shared by the managers. Keep the responsibilities separated:

- `css/themes.css` owns the named theme palettes, typography, shapes and semantic design tokens. Components must use these tokens rather than define their own palette.
- `css/manager-shell.css` owns the shared manager topbar, action row, year control, theme picker, top tabs and their responsive behaviour.
- `css/character-manager.css` owns Character Manager page layout and character-tab components. It must not redeclare the topbar or top-tab chrome.
- `css/common.css` owns generic controls, modal frame, modal footer and shared selector primitives.
- `css/character-modals.css` owns the content and layout of Character Manager's create, edit, family, birth, adoption, surrogacy, death and related modals.

## Reference header and tabs

The exact shared replication contract, including the two-row topbar order, icon requirements, responsive behaviour and tab markup, is documented in [Manager Shell Standard](manager-shell-standard.md). Character Manager is the source example for that contract.

The header title is **Characters**. The theme control is icon-only; its accessible label and tooltip report the current theme. Keep the action controls inside `.topbar-actions` so the mobile header can scroll them without displacing the menu, dashboard link or title.

The top tabs use `.manager-subtabs`, `.manager-subtab`, `.manager-subtab-icon` and `.manager-subtab-label`. Keep the icon and label as separate elements. On narrow screens the shared shell presents the tabs as an icon-only horizontal rail.

## Modal rules

Modal modules should emit semantic classes and leave presentation to CSS. Do not add inline `style=` attributes to modal HTML. Use `hidden` for initially concealed sections and toggle the `hidden` property from JavaScript when the visibility is part of the interaction.

When adding a modal or a new modal component, add its selectors to `character-modals.css` and confirm that it remains legible in every theme. The generic dialog frame remains in `common.css`; do not duplicate it in a domain stylesheet.

## Theme rules

The theme picker is populated from `ThemeSwitcher.themes`. All 23 named themes retain their own background, surface, foreground and accent palette, with their art direction defined in `themes.css`. Do not flatten these palettes into a single generic dark/light override. Use semantic tokens such as `--bg`, `--bg2`, `--text`, `--accent`, `--border`, `--danger` and `--warning`.
