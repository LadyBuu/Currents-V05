# Matchmaker

**Main page:** `Matchmaker.html`  
**Tab logic:** `js/tabs/matchmaker-tabs.js` `js/tabs/matchmaker-romance.js` `js/tabs/matchmaker-heartbreak.js` and `js/tabs/matchmaker-residence.js`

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

## Heartbreak

Lists ongoing couples (committed or courting, both alive) with their shared children, youngest first, and ends a relationship by divorce or breakup with a year and reason. It has its own search and age filters; the shared age filter is hidden.

## Residence

Matches households that have living members but no home to vacant residence units, with up to five suggestions scored on room, location and condition. Assignment is confirmed by the user and goes through `ResidenceSystem.assignHouseholdToUnit`. It has its own search; the shared age filter is hidden.

## Automatic matchmaking

A role can be marked **Excluded from automatic matchmaking**. Anyone holding such a role is skipped by Surprise Me, Late Spring and `MatchmakingQueries`, and is labelled "no auto-match" in the Romance list. Manual pairing and existing relationships are unaffected.

## Selection controls

Romance uses its own two-person selection bar. Friendship uses the shared floating Match / Unselect all bar. Polygamy uses its rank-eligible and single-character selectors rather than the multi-select floating bar.


## Surprise Me

Surprise Me considers unpartnered eligible characters. Opposite-sex pairs retain the normal age-gap weighting; same-sex male/male and female/female pairs are also eligible but receive a substantially lower selection probability (12% of the equivalent age-gap chance). A visible warning is shown on any same-sex suggestion. The feature does not treat same-sex matches as impossible.


## Styling and location hierarchy

Matchmaker page styling lives in `css/matchmaker.css`; the Romance-specific legacy stylesheet remains loaded before it for any rules not yet consolidated. `Matchmaker.html` has no page-level inline style blocks. Keep page selectors scoped to Matchmaker and let `manager-shell.css` handle only the shared header/tab shell.

The compact layout is intentional, but containers must remain theme-aware. Use the shared theme variables (especially `--radius`, `--shadow`, `--surface`, `--bg2`, `--bg3`, `--border` and `--accent`) rather than hard-coded visual values so each theme can change the container shape, depth and palette.

Romance and Friendship display the geographic hierarchy as nested, collapsible containers. Characters are grouped at their actual location; parent containers remain visible when they contain people in descendant locations, and their counts include everyone below them. Romance uses the same country/region/district/county-style hierarchy rather than flattening every character into a single-level location list. Containers start expanded on first render, and a user's collapsed/expanded choices persist while the list is refreshed. Male and female columns retain fixed left/right positions, even when one side has no entries.


Surprise Me location priority
-----------------------------

Surprise Me now prioritises geographic proximity before choosing a pair. It
first considers compatible candidates in the exact same current location
(hierarchy distance 0). If no unused compatible pair remains there, it moves
out one level at a time: candidates in sibling locations sharing the nearest
parent are preferred before candidates whose nearest shared ancestor is
higher in the location tree. The canonical location hierarchy distance is
used, so custom location types and deeper-than-standard hierarchies work
without relying on location names. Unknown or disconnected locations are a
last-resort tier for adult pairs. If either person is under 20, Surprise Me
requires both people to have the same exact, known current location; it will
not pair them across locations or treat two unknown locations as a match.
This is a hard rule in both the Romance tab and the shared matchmaking query.
Age-gap and gender-preference rules still apply, and accepted pairs are
removed from the remaining candidate pool.


## Shared character identity markers

The Romance candidate rows use `CharacterPickerKit.badges()` for the same gender and deceased markers shown in the shared character selector. This keeps identity indicators consistent without replacing Matchmaker's own age, relationship-history, location grouping or two-person selection behaviour. The shared selector remains responsible for its own contextual filters; Matchmaker retains its dedicated list filters because its candidate grouping and relationship-status rules differ.
