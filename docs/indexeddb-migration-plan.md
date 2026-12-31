# IndexedDB migration plan

Status: **implemented** (2026-12-31). The sections below are the original plan; this is how the build differs.

- Pages did not need boot changes one by one. Later scripts are marked `type="text/world"` and `js/core/world-boot.js` (always last) runs them once the world is read. **New pages and new scripts must follow this.**
- `js/core/world-store.js` holds the database copy, so `storage.js` and `saveMasterData()` stay synchronous. `flushPendingSave()` did not need to return a Promise; only import waits for the disk.
- There is no `previous` record and no `beforeunload` warning. Writes are issued immediately with `commit()`, tested to survive an instant reload or tab close.
- The old save is moved to `stillwaters_master_backup`.
- Browser tests use `tests/browser/helpers/world-ready.js` to wait for the boot.
- Steps 1 to 4 shipped together. Step 5 (removing the old compression writer and backup) is still to do.

## Why

The world is about 8 MB as JSON. `localStorage` allows roughly 5 million characters per site. `SWLZW3` compression (PR #138) should fit today's world with room to spare, but it is a delay, not a fix: it costs CPU on every save and the ceiling stays. IndexedDB is normally limited by free disk space.

## What must not change

- `window.masterData` stays in memory and every read stays synchronous.
- No data is lost or silently replaced, at any step.
- Export and import files keep their format.
- Existing saves (raw JSON, `SWLZW1`, `SWLZW2`, `SWLZW3`) all load.

## Where we are

- `js/core/storage.js` is the only reader and writer of the world (`stillwaters_master`).
- `saveMasterData()` is synchronous and returns `true` only when written. About 100 call sites in 50 files rely on that, several to roll back on failure.
- Pages call `initializeStorage()` synchronously, and most of their scripts load after it (CharacterManager: 209 of 225).
- Other tabs are noticed through the `storage` event.

IndexedDB is asynchronous, so loading and saving are the two real problems.

## Design

### Storage

Database `worldbuilder`, object store `world`, one record `current`: `{ revision, savedAt, envelope }`. The envelope is stored as an object (structured clone): no stringify, no compression. A second record, `previous`, keeps the last good copy, written in the same transaction.

One record, not one per character: simple, atomic, and the same model as today. Splitting can come later if saving 8 MB proves slow (measure first).

### Saving

`saveMasterData()` stays synchronous. Its `true` changes meaning from "written" to "accepted": the snapshot was cloned and a transaction issued (`put` then `commit()`).

- If the transaction later fails, the data stays dirty, `masterDataSaveStatus` reports `error`, and Retry works as now.
- `flushPendingSave()` returns a Promise that resolves when the write is committed. Export, import, wipe, reset and migration must await it. Every current caller needs checking, because a Promise is always truthy.
- Call-site rollbacks still catch immediate failures. They will not catch a late failure. With disk-sized quotas this is rare, and it is reported rather than hidden.
- While a write is in flight, `beforeunload` warns.

### Loading

`initializeStorage()` starts loading and exposes `window.storageReady` (a Promise). Page bootstraps run after it resolves.

Scripts that read `masterData` while they are being parsed will break, so they must be found first: delay the data on each page in a test and collect the errors. Move that work into each module's init.

### Other tabs

After each commit, write a small `revision` number to `localStorage`. The existing `storage` event and the synchronous stale-write check then work almost unchanged.

### Moving existing data

On first load with no IndexedDB record:

1. Read and decode the `localStorage` save.
2. Write it to IndexedDB.
3. Read it back and compare.
4. Only then set a marker saying the world now lives in IndexedDB.

Any failure leaves `localStorage` in charge. The old save is kept, untouched, as a backup until one release later. If the marker is set but the database is empty (cleared by the browser), show a warning and offer the backup. Never load it silently, since it may be old.

Also call `navigator.storage.persist()` to ask the browser not to evict the data. If IndexedDB is unavailable, keep using `localStorage`.

## Steps (one PR each)

| # | Change | Changes behaviour? |
|---|--------|--------------------|
| 1 | Storage adapter (IndexedDB, plus in-memory for Node tests) with tests | No |
| 2 | `storageReady` and page bootstraps wait for it, still on `localStorage` | Boot order only |
| 3 | `flushPendingSave()` returns a Promise; update callers | Slightly |
| 4 | Switch to IndexedDB with the data move, backup and warning | **Yes** |
| 5 | Remove the old copy and the compression writer (keep decoders) | Cleanup |

## Testing

- Every page boots with slowed storage and no errors.
- Move tests for each old save format, a failed write, and a cleared database.
- Navigate to another page immediately after saving; the change must be there.
- Two tabs: the existing conflict tests still pass.
- A generated 10 MB world: time the load and save.

## Risks

- **Late save failure** is reported after a command has already said it succeeded. Accepted; see Saving.
- **Leaving the page mid-write** is the main one to prove in testing. If it loses writes, navigation has to wait for the flush.
- **Browser eviction** applies to `localStorage` too. Regular exports remain the real backup.
- **Parallel work:** others on this repo should avoid `storage.js` and page boot scripts while steps 2 to 4 are open.
