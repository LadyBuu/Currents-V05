# Matchmaker

**Main page:** `Matchmaker.html`  
**Tab logic:** `js/tabs/matchmaker-tabs.js` and `js/tabs/matchmaker-romance.js`

## Romance tab age eligibility

The Romance tab includes characters aged **12 and older**. The Under 18 filter represents ages **12–17**, matching the relationship matchmaking policy's default minimum age of 12. It is not an adults-only manager.

The Romance tab's age groups are:
- Under 18: 12–17
- 18–24
- 25–34
- 35–44
- 45–54
- 55–64
- 65–74
- 75+

The age-group checkboxes filter the visible character list. Leaving every age group unchecked retains the existing behaviour of showing every eligible age. The numeric minimum-age field also starts at 12, so users can narrow the range without accidentally making younger children eligible.

Surprise Me uses the same candidate pool and continues to exclude deceased characters, characters with active partners, and pairs outside its age-gap preference. Late Spring remains a separate widowed-character workflow with its own age floor.

## Other Matchmaker tabs

Friendship and polygamy use the shared age-range filter in `Matchmaker.html`:
- Under 18
- 18–24
- 25–34
- 35–44
- 45–54
- 55–64
- 65–74
- 75+
- Unknown

The shared filter is not the Romance tab's filter. Romance renders its own age controls because it has additional numeric and relationship-status filters.

## Selection controls

Romance uses its own two-person selection bar. Friendship uses the shared floating Match / Unselect all bar. Polygamy uses its rank-eligible and single-character selectors rather than the multi-select floating bar.


## Surprise Me

Surprise Me considers unpartnered eligible characters. Opposite-sex pairs retain the normal age-gap weighting; same-sex male/male and female/female pairs are also eligible but receive a substantially lower selection probability (12% of the equivalent age-gap chance). A visible warning is shown on any same-sex suggestion. The feature does not treat same-sex matches as impossible.


## Styling

Matchmaker presentation is consolidated in `css/matchmaker.css`, loaded after `css/matchmaker-romance.css`. `Matchmaker.html` intentionally contains no page-level inline style blocks. Keep page-specific selectors scoped to Matchmaker; the shared `css/manager-shell.css` is loaded afterwards and should only handle the shared responsive header/tab shell. Avoid reintroducing duplicate inline overrides or page-wide generic selectors. The visual treatment is compact and deliberately boxy: thin borders, small type, restrained spacing, and nested location panels rather than large rounded cards. The Romance tab retains its original filter and location-list structure while sharing the same visual tokens.
