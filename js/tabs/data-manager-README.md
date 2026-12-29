# Data Manager

The Data Manager page is `DataManager.html`.

## Styling ownership

- `css/themes.css` provides theme tokens.
- `css/common.css` provides shared controls and utilities.
- `css/data-manager.css` owns the Data Manager frame and all four tab
  component styles.
- `css/manager-shell.css` owns the shared responsive topbar and tab rail.
  It is loaded after `data-manager.css` in the document head.
- `js/core/manager-shell.js` normalises the header and tab markup.

The Location Types, Government Types, Ranks and Categories tab modules now
contain rendering and behaviour only. They must not inject `<style>` blocks
or append CSS to the document head. Add their component selectors to
`css/data-manager.css`.

## Tab modules

- `js/tabs/location-type-manager-tab.js`
- `js/tabs/government-type-manager-tab.js`
- `js/tabs/rank-manager-tab.js`
- `js/tabs/category-manager-tab.js`

Shared controls such as buttons and empty states remain in `common.css`.
Do not duplicate those shared rules in the Data Manager stylesheet.
