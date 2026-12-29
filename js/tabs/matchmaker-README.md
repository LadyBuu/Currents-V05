# Matchmaker

**Main page:** `Matchmaker.html`  
**Tab logic:** `js/tabs/matchmaker-tabs.js` and `js/tabs/matchmaker-romance.js`

## Romance tab age eligibility

The Romance tab includes characters aged **12 and older**. The Under 18 filter represents ages **12–17**, matching the relationship matchmaking policy's default minimum age of 12. It is not an adults-only manager.

The Romance tab's age groups are:
- Under 18: 12–17
- 18–35
- 36–50
- 51+

The age-group checkboxes filter the visible character list. Leaving every age group unchecked retains the existing behaviour of showing every eligible age. The numeric minimum-age field also starts at 12, so users can narrow the range without accidentally making younger children eligible.

Surprise Me uses the same candidate pool and continues to exclude deceased characters, characters with active partners, and pairs outside its age-gap preference. Late Spring remains a separate widowed-character workflow with its own age floor.

## Other Matchmaker tabs

Friendship and polygamy use the shared age-range filter in `Matchmaker.html`:
- Under 18
- 18–25
- 26–35
- 36–50
- 51+
- Unknown

The shared filter is not the Romance tab's filter. Romance renders its own age controls because it has additional numeric and relationship-status filters.

## Selection controls

Romance uses its own two-person selection bar. Friendship uses the shared floating Match / Unselect all bar. Polygamy uses its rank-eligible and single-character selectors rather than the multi-select floating bar.
