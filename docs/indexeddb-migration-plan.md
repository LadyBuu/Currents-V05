# IndexedDB migration: implementation record and remaining work

**Status (2027-01-02):** Core migration implemented on 2026-12-31; missing-world recovery hardened by merged PR #380. The old localStorage backup and fallback compression codec remain; retirement cleanup and the durability-boundary audit are not complete. This document records the implementation that exists in source, not the original proposed design.

## Implemented architecture

### Storage ownership

- `js/core/world-store.js` owns the IndexedDB connection and keeps a synchronous in-memory text mirror for `js/core/storage.js`.
- Database: `worldbuilder`; object store: `world`; active record key: `current`.
- The record contains `{ rev, savedAt, text }`. The `text` field is the serialized world payload. IndexedDB does **not** currently store a structured-cloned envelope or a second `previous` record.
- `storage.js` remains the canonical schema/migration and serialization layer. It reads and writes through `WorldStore` when IndexedDB is active, otherwise it uses the legacy `localStorage` key `stillwaters_master`.
- The application keeps `window.masterData` synchronous. Page scripts are deferred as `type="text/world"`; `js/core/world-boot.js` is last and runs them after `WorldStore.prepare()` and storage initialization.

### First migration from localStorage

When IndexedDB has no current record and there is no published world revision:

1. Read the existing `stillwaters_master` payload.
2. Write it to IndexedDB.
3. Read the record back and compare the payload.
4. Only after a matching read-back, remove the original key and retain its value under `stillwaters_master_backup`.
5. Adopt the IndexedDB record and publish its revision through `world_revision` in localStorage.

If backup creation fails after the original key is removed, the implementation attempts to restore the original key. If the IndexedDB move fails before the migration marker is published, `world-store.js` permits the existing localStorage path to remain active.

### Saving and cross-tab coordination

- `saveMasterData()` remains synchronous for existing callers. With IndexedDB active, `WorldStore.setItem()` issues a transaction and returns without waiting for its asynchronous completion. The synchronous save result therefore means the write was accepted/issued, not that the transaction is durably complete.
- A later IndexedDB transaction failure rolls the in-memory mirror back to the last durable payload, updates the error state and notifies the registered error listener. `world-boot.js` displays a persistent save-error banner.
- `WorldStore.flush()` exposes a Promise for outstanding writes. Do not assume every export, import, reset or navigation path awaits it without checking that caller in source.
- A small `world_revision` localStorage value is published to notify other tabs. The storage listener refreshes the IndexedDB record and dispatches `worldStoreChanged`.
- `navigator.storage.persist()` is requested on a best-effort basis; browser eviction and device loss remain possible. Regular exports are still required as user-controlled backups.

### Compression and compatibility

- When IndexedDB is active, `storage.js` stores the serialized JSON text without LZW compression.
- When IndexedDB is unavailable, the localStorage fallback still uses the current compressed writer when it produces a smaller payload.
- The decoder retains compatibility with legacy `SWLZW1`, packed `SWLZW2`, current `SWLZW3` and raw JSON saves.
- The compression writer and decoder are therefore not interchangeable cleanup targets: removing the old localStorage writer must not remove legacy read compatibility.

## Recovery boundary and current correction

If a revision marker exists but the IndexedDB record is missing, the application must not interpret the missing payload as a first-run world and silently initialize defaults. It may offer the retained localStorage backup, but restoration must be explicit because that backup may be stale.

**Fixed in PR #380**, merged as `e54151dc872e71635b82dd20090b9ebe285236bb`: the previous implementation returned successfully when no backup existed or when the user declined restoration, allowing storage initialization to continue as an empty world. Both cases now reject preparation so `world-boot.js` stops before application data is initialized. Real Chromium coverage exercises missing-backup failure, declined restoration and confirmed restoration. Exact PR head `d9c3a150816d0e6b8be311ec63a3b43e0c0afdc5` passed Node and Chromium/browser-storage jobs in [run #53304931636](https://github.com/LadyBuu/Currents-V05/actions/runs/53304931636).

## Verification currently present

- `tests/storage-compression.test.js`: current LZW round-trip and legacy decoder compatibility.
- `tests/storage-schema-migrations.test.js`: schema migration, normalization and persistence behaviour in the Node harness.
- `tests/storage-cross-tab-conflict.test.js`: cross-tab stale-write conflict behaviour.
- `tests/browser/data-wipe-browser.test.js`: real-browser manager save/reload and two-tab stale-write coverage.
- `tests/browser/indexeddb-migration.test.js` (#380, merged): three real Chromium cases cover missing-record failure, declined backup restoration and confirmed restoration. Both Node and Chromium/browser-storage jobs passed on exact PR head `d9c3a150816d0e6b8be311ec63a3b43e0c0afdc5` in [run #53304931636](https://github.com/LadyBuu/Currents-V05/actions/runs/53304931636).

These tests do not establish that every browser, eviction mode or every navigation/export path has been exercised.

## Remaining work

1. **Merge and verify PR #380** on its exact head before treating missing-database recovery as fixed.
2. **Audit all durability boundaries.** Trace calls to `WorldStore.flush()`, export, import, reset, wipe and navigation. Confirm which operations await IndexedDB transaction completion and which only observe synchronous acceptance.
3. **Review late-write failure semantics.** Commands may already have returned success before an IndexedDB transaction fails asynchronously. Confirm that user feedback and retry behaviour are sufficient, and do not claim command-level rollback for a late failure unless it is implemented.
4. **Retire the localStorage backup only after a deliberate release/compatibility decision.** Confirm users have had an appropriate backup window and that missing-database recovery remains safe.
5. **Remove the localStorage compression writer only if the fallback is intentionally retired.** Keep all legacy decoders for as long as old saves may be imported or restored.
6. **Keep the real-browser reload and cross-tab tests.** Add explicit coverage for any durability boundaries discovered by the audit above.

## Original design deviations

The original proposal described a structured-cloned envelope, a second IndexedDB `previous` record, Promise-based `flushPendingSave()`, and a `beforeunload` warning. Those are not the current implementation contracts described above. Source code is authoritative; do not use the original proposal text as a specification for the shipped adapter.
