# EventLog retention policy

**Status:** Accepted operational policy  
**Owner:** `js/events/eventLogger.js`

## Decision

The EventLog is a bounded in-app recent-history feed, not the authoritative long-term archive of every event ever generated. It retains the newest **5,000 entries**. When a new event takes the collection over that limit, the oldest entries are removed first.

This limit is intentional for predictable browser-storage use and acceptable for the current timeline/diagnostics workflow. It is not a promise of permanent historical retention. Worlds that require a complete lifetime chronology need an explicit archive/export feature before relying on EventLog as their sole record.

## Data and export implications

- The retained EventLog is stored in the canonical world data and is included in a normal full-world JSON export.
- Entries already evicted by the 5,000-entry cap cannot be recovered from that export.
- The current implementation does not maintain an archive collection, rotate archive files, or export evicted entries automatically.
- The cap applies to the whole world EventLog, not separately per category, location or year.
- Historical subject IDs and names are snapshots. Eviction does not alter other domain records or their historical provenance.

## Verification

Automated tests assert that:
1. Appending entry 5,001 keeps the collection at 5,000 and evicts only the oldest entry.
2. Logs at or below the cap are not trimmed.
3. A malformed non-array legacy EventLog container is replaced with an array before a new event is written.

If long-term event preservation becomes a product requirement, replace this policy with a designed archive/export workflow. Simply increasing the cap would only postpone data loss and increase browser-storage pressure.
