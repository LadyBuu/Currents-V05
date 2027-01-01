# ANNUAL-01 Gate B — Enterprise Owner Succession

## Character-owned enterprise decisions

Character-owned enterprises are not transferred automatically when their owner dies. The user must choose one of the existing explicit actions: inherit, sell, takeover, or close.

`IndustryCommands.resolveOwnerDeath` now accepts an optional effective `year` and `sourceEventId`. A successful decision appends an `owner_changed` history event containing:
- previous and new owner type/ID;
- the selected action;
- effective year;
- `source: 'character_death'`;
- the stable source event ID.

The canonical owner and the dated event are committed inside the existing cross-domain transaction. Failed multi-enterprise operations still roll back rather than leaving a partially transferred estate.

## Retry and correction semantics

- Repeating the same source event and decision is idempotent and does not persist another transfer.
- The retry remains idempotent even if the successor has since died; successor eligibility is only checked when making a new decision.
- Correcting the death year updates the original source-keyed ownership event without changing the successor, provided no same-year or later owner event makes the ordering ambiguous and the canonical owner is still the selected successor.
- If a later owner event exists, the correction fails closed rather than overwriting it.
- Historical sale proceeds are rejected. Current-state enterprise profit and current household wealth cannot safely represent a historical sale or be posted into a past household balance without a separate source-keyed financial correction.

## Household-owned enterprise boundary

An enterprise owned by a household remains owned by that household when its head dies. The death of a household member is not a change of legal owner. PR #319 now source-keys household membership/headship inheritance and admits an external heir with no existing household into the deceased household; in that case, the enterprise remains owned by the same household and no enterprise owner change is required.

Transfer to an external heir's **existing** household remains deliberately blocked. The inheritance cascade refuses before changing either household because the project has no approved policy for merging/moving household membership or transferring household-owned enterprises while preserving the source household's other members and assets. Do not infer that transfer or treat the blocked cascade as a successful estate settlement.

## Verification

Focused tests in `tests/industry-owner-succession-transaction.test.js` cover effective-year history, historical heir eligibility, idempotent retry, retry after successor death, corrected death year, later-owner conflict, and refusal to post historical sale proceeds.

The change requires full Node and Chromium CI on the final PR head before merge.
