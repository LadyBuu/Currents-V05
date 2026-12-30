# DATA-01 Legacy/imported-world integrity and EventLog retention audit

**Date:** 2026-12-30  
**Scope:** Read-only integrity diagnostics against representative imported-world shapes, plus the EventLog retention contract.

## Legacy/imported-world fixtures

Added three fixture-driven regression cases to `tests/integrity-report.test.js`:

- A clean minimal legacy world with optional collections omitted. The audit completes without validator failures and does not seed missing fields.
- A partially missing imported world with dangling household, Education and Industry references, plus an EventLog subject pointing to a deleted character. Live dangling references are reported, historical EventLog subject IDs remain provenance, and the payload remains byte-for-byte unchanged.
- Malformed legacy collection and record shapes across Character, Household, Education, Industry and EventLog. The audit reports stable issue identities across repeated runs, records the expected shape errors, and does not normalise or mutate the source data.

The tests exercise the production `DataIntegrity.audit()` implementation through the existing Node harness. They do not claim exhaustive coverage of every historic schema revision or every optional field in every domain. In particular, they are representative resilience fixtures, not a substitute for maintaining versioned real-world import samples as new migration formats are introduced.

## EventLog retention decision

The existing logger implements a rolling cap of 5,000 entries and removes the oldest entries when a new event exceeds the cap. This is now documented as an explicit product policy: EventLog is a bounded recent-history feed, not a complete lifetime archive. Full-world JSON exports contain only entries still retained at export time. There is no automatic archive or recovery path for evicted entries.

Added `tests/event-log-retention.test.js` to verify the exact boundary, oldest-first eviction, no trimming below the limit, and recovery from a malformed non-array legacy container.

## Files changed

- `tests/integrity-report.test.js`
- `tests/event-log-retention.test.js`
- `docs/integrity-diagnostics-contract.md`
- `docs/event-log-retention-policy.md`
- `docs/data-01-legacy-import-integrity-audit-2026-12-30.md`

## Acceptance boundary

The DATA-01 work is implemented at the representative-fixture level and the retention decision is documented and tested. Acceptance still depends on the full Node regression suite and Chromium/Pages CI for the resulting main-branch commits. No production world data was modified, repaired, migrated or seeded.
