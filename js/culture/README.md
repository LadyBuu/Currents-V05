# Culture Manager

The Culture Manager page shell is `CultureManager.html`.

## Styling ownership

- `css/themes.css` provides theme tokens.
- `css/common.css` provides shared controls and utilities.
- `css/culture-manager.css` owns Culture Manager layout, culture list rows,
  editor cards, appearance controls, mythology controls and Names tab styles.
- `css/manager-shell.css` owns the shared responsive topbar and tab rail.
  It is loaded after the page stylesheet in the document head.
- `js/core/manager-shell.js` normalises the topbar and tab markup after page
  startup. Do not add a second inline manager-shell override block.

Keep new Culture Manager styles in `css/culture-manager.css`. Use theme
variables rather than fixed colours, and avoid inline style blocks or
page-level copies of the shared header/tab rules.

## Culture names and surname inheritance

Open a culture, then go to **Names → Surname Rules**.

For ordinary family inheritance:

1. Set Rule Type to **Family surname (inherited)**.
2. Set Surname Source to **Father**, **Mother** or **Both parents**.
3. Save the rules.

The rule is stored in `masterData.data.nameLists[cultureId].rules`, keyed by
the culture ID. It is managed through `NameCommands`, not by editing the
culture record directly.

At birth, the surname rule is evaluated against the actual parent pair. A rule
stored on the mother's culture can therefore select the father's surname.
When no rule produces a surname, the mother's existing surname is used first,
then the father's. A random surname from the culture pool is used only when
the rule type is explicitly **Random surname from pool**.

The culture's naming lists still supply generated given names. The Names tab
also supports patronymic/matronymic, ancestor-chain and random-pool surname
rules; those rule types should be configured deliberately because they replace
simple family-surname inheritance.
