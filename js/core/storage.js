/**
 * =============================================================================
 * STILL WATERS - PERSISTENCE / STORAGE MANAGEMENT (storage.js)
 * =============================================================================
 *
 * LOCATION: js/core/storage.js
 *
 * SINGLE SOURCE OF TRUTH for persistence.
 *
 * SCOPE:
 *   - localStorage read/write
 *   - Cross-tab coordination
 *   - Load/save/reload/reset orchestration
 *   - Import (with validation before install)
 *   - Debounced save scheduling via markDataDirty
 *   - Domain state pulling (RelationshipState) before save
 *
 * OUT OF SCOPE:
 *   - Schema shape and default data -> storage-schema.js
 *   - Schema migration -> explicit versioned migrations are applied here;
 *     unsupported numbered schemas are rejected rather than relabelled
 *   - Export/download -> exportUtils.js
 *   - Cache invalidation orchestration -> mutation boundaries (but
 *     storage.js performs the invalidation at the cross-tab boundary)
 *   - UI feedback -> caller
 *   - Multi-writer locking or atomic compare-and-swap (not available in localStorage)
 *
 * SEMANTIC RULES:
 *   - markDataDirty() marks the data dirty AND schedules a debounced
 *     save. This is the single persistence trigger for every domain
 *     that writes to masterData.data.
 *
 *   - saveMasterData() is the canonical synchronous persistence
 *     operation. It returns true ONLY if the write actually succeeded.
 *     It clears any pending debounced save (the write just happened).
 *
 *   - saveMasterDataOrThrow() is a wrapper for callers that prefer
 *     throw-on-failure semantics.
 *
 *   - load: no entry -> defaults; valid entry -> load; corrupt entry ->
 *     signal failure without replacing window.masterData.
 *
 *   - import: does not report success if validation or save failed.
 *
 *   - reset: does not delete the storage key before attempting to save
 *     defaults.
 *
 *   - cross-tab: detects remote writes while local data is dirty, blocks
 *     ordinary saves when the stored payload differs from this tab's last
 *     observed payload, and requires explicit reload or keep-local
 *     resolution. This is optimistic compare-before-write, not atomic CAS.
 *
 * DOMAIN STATE PULLING (NEW):
 *
 *   RelationshipState keeps its records in a closure and notifies via
 *   markDataDirty(). It does not write to masterData.data directly (its
 *   header explicitly forbids it: "no persistence decision (only
 *   markDataDirty is called)"). Without intervention, the save path
 *   would serialize whatever masterData.data.relationships was last
 *   loaded as — which is [] if the field was never populated — and
 *   every relationship would be lost on the next reload.
 *
 *   To fix this without violating RelationshipState's contract,
 *   _performSave now pulls RelationshipState.snapshot() into
 *   masterData.data.relationships right before serializing. This is a
 *   one-write-per-save operation; RelationshipState stays free of
 *   persistence knowledge, and the canonical save blob carries the
 *   current relationship state.
 *
 *   The corresponding read half already exists: RelationshipState's
 *   masterDataUpdated listener calls _reloadFromMasterData(), which
 *   reads masterData.data.relationships. So the round-trip is complete.
 *
 *   This pattern must be extended to any future domain that:
 *     - holds canonical records in a closure
 *     - signals mutations via markDataDirty()
 *     - does not write to masterData.data directly
 *
 *   Add a pull block to _performSave for each such domain.
 *
 * LEGACY SAVE MARKERS
 *
 *   The load path can produce three envelope-level markers:
 *
 *     _legacyEnvelopeLess
 *       Set when the persisted blob had no envelope wrapper (a save
 *       predating the current envelope format). The envelope is
 *       wrapped with the current STORAGE_SCHEMA_VERSION, but the label
 *       is synthetic — future migration tooling reads this
 *       marker to know the declared version is a guess.
 *
 *     _yearCoerced
 *       Set when the persisted currentYear was present but invalid and
 *       normalizeMasterData replaced it with TIME_CONSTANTS.DEFAULT_YEAR.
 *       Surfaced in loadMasterData's result.warnings; also preserved
 *       on window.masterData until the next save.
 *
 *     _preservedUnknownTopLevel
 *       Set when the caller of normalizeMasterData opts in via
 *       _preserveUnknownTopLevel on the input envelope. storage.js does
 *       not currently opt in (it does not want to enumerate unknown
 *       fields on every load); the marker exists for migration tooling.
 *
 *   _performSave strips all three markers from the serialized envelope.
 *   The in-memory window.masterData keeps them (so subsequent reads of
 *   window.masterData see the load-time state), but the persisted form
 *   does not. Without this stripping, a marker set on load would
 *   reappear on every subsequent load forever, even after the
 *   underlying issue (envelope-less save, coerced year) was resolved.
 *
 * WARNINGS ON LOAD
 *
 *   loadMasterData's result object carries a `warnings: string[]` field
 *   that summarizes any lossy normalization that occurred. Empty when
 *   nothing lossy happened. Populated from _yearCoerced. Callers that
 *   want to surface this to the user (e.g. "your current year was
 *   corrupt and got reset to the default") read result.warnings.
 *
 * DOMAIN PERSIST CONTRACT (IMPORTANT):
 *   Domain persist() functions (name-commands.js, rank-commands.js,
 *   education-commands.js, etc.) return { success, reason? }. They MUST
 *   use one of these two patterns:
 *
 *     Pattern A (recommended):
 *       var ok = window.saveMasterData();
 *       if (ok === true) return { success: true };
 *       var err = window.getLastSaveError();
 *       return { success: false, reason: err ? err.message : 'unknown' };
 *
 *     Pattern B:
 *       try {
 *           window.saveMasterDataOrThrow();
 *           return { success: true };
 *       } catch (e) {
 *           return { success: false, reason: e.message };
 *       }
 *
 *   Pattern C (BROKEN, was used by name-commands.js pre-fix):
 *       try {
 *           window.saveMasterData();   // return value discarded
 *           return { success: true };  // always success
 *       } catch (e) { ... }
 *
 *   Pattern C silently reports success on every failed save. Do not
 *   reintroduce it.
 *
 * CROSS-TAB CONFLICT:
 *   The policy prevents an ordinary stale save after this tab has observed
 *   a different stored payload. Explicit Keep Local is the only one-write
 *   override. This remains optimistic compare-before-write, not an atomic
 *   multi-writer lock: a write can still occur between the comparison and
 *   localStorage.setItem().
 *   changes. Preventing that requires a revision/compare-before-write
 *   strategy, which is out of scope for this module.
 *
 * CROSS-TAB CACHE INVALIDATION:
 *   When a cross-tab reload replaces window.masterData, the accessor
 *   cache (accessors.js) is stale. This module invalidates it via
 *   window.invalidateAccessorCaches() BEFORE dispatching
 *   masterDataUpdated, so every domain that hydrates from the event
 *   sees a fresh accessor cache. Domains that hydrate from the event
 *   do NOT need their own invalidation call; doing so is redundant but
 *   harmless.
 *
 * PERSISTENCE TRIGGER (IMPORTANT):
 *   Every domain that mutates canonical data calls window.markDataDirty().
 *   That call schedules a debounced save.
 *
 * SCHEMA OWNERSHIP:
 *   storage.js owns BYTES. It does not own schema meaning.
 *   The current schema version and default data factory come from
 *   storage-schema.js, which is a required dependency.
 *
 * MIGRATION:
 *   Numbered envelopes use explicit version-to-version migrations.
 *   v3 -> v4 adds placesOfWorship; v4 -> v5 adds personal finance
 *   collections; v5 -> v6 adds householdAssets. Each step adds only a
 *   missing collection and preserves existing fields and records.
 *   Normalization runs before the migrated envelope is installed; the new
 *   envelope is then written atomically. If persistence fails, the original
 *   stored value remains intact and the in-memory migrated data is marked
 *   dirty for retry.
 *   Unsupported older/newer versions are rejected. Envelope-less legacy
 *   blobs remain a separately marked compatibility path.
 *
 * STORAGE COMPRESSION:
 *   JSON is UTF-8 encoded and LZW-compressed before localStorage writes when
 *   the resulting base64 payload is smaller than the raw JSON. The SWLZW1:
 *   prefix identifies compressed entries. Reads transparently decode these
 *   entries; existing plain-JSON saves remain readable and are converted
 *   to the compact format on their next successful save.
 *
 * DEPENDENCIES (REQUIRED):
 *   - time.js:          TIME_CONSTANTS (for schema defaults via storage-schema)
 *   - storage-schema.js: createDefaultMasterDataOverride, normalizeMasterData,
 *                        STORAGE_SCHEMA_VERSION
 *
 * OPTIONAL:
 *   - accessors.js:      invalidateAccessorCaches (used at cross-tab reload)
 *   - validation.js:     validateImportData (used by import; if absent,
 *                        import rejects the file rather than installing
 *                        unvalidated data)
 *   - relationship-state.js: RelationshipState.snapshot() (pulled into
 *                        the save envelope by _performSave)
 *
 * ICON POLICY: No emojis. No icons.
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision:
 *     - _performSave now pulls RelationshipState.snapshot() into
 *       masterData.data.relationships before serializing. Without this,
 *       RelationshipState's closure-held records were never serialized
 *       (the module forbids itself from writing to masterData directly,
 *       and the save path never reached into the closure). The result
 *       was that creating a relationship marked the data dirty, the
 *       save succeeded, but the saved blob contained no relationship
 *       records. Every relationship was silently lost on the next
 *       reload. See DOMAIN STATE PULLING in the header for the
 *       reasoning and the pattern for future domains.
 *
 *     - This is paired with two required additions to storage-schema.js:
 *       "relationships: []" in the default factory, and "'relationships'"
 *       in normalizeMasterData's arrayKeys. Without both, the load path
 *       drops the field even when it is correctly written by the save
 *       path. See storage-schema.js REFACTOR HISTORY.
 *
 *     - _isEnvelopeLessDataBlob path now sets _legacyEnvelopeLess: true
 *       on the synthetic envelope before calling normalizeMasterData.
 *       Prior revisions wrapped the blob with the current schemaVersion
 *       without any marker, so migration tooling could not distinguish
 *       "legacy save that was wrapped" from "save actually written at
 *       the current version". See LEGACY SAVE MARKERS.
 *
 *     - _performSave now strips _legacyEnvelopeLess, _yearCoerced, and
 *       _preservedUnknownTopLevel from the serialized envelope before
 *       JSON.stringify. The in-memory window.masterData keeps them (so
 *       post-load inspection sees the load-time state), but the
 *       persisted form does not. See LEGACY SAVE MARKERS.
 *
 *     - loadMasterData's result gains a warnings: string[] field
 *       surfacing _yearCoerced. Empty when nothing lossy happened.
 *       Existing callers reading { ok, source, error } are unaffected.
 *       See WARNINGS ON LOAD.
 *
 *     - _handleMasterDataUpdated now clears _lastSaveError after a
 *       successful reload, so getLastSaveError() reflects the most
 *       recent storage-touching operation (which was the reload, not
 *       some prior failed save).
 * =============================================================================
 */

(function() {
    'use strict';

    // =========================================================================
    // 0. DEPENDENCY GUARDS
    // =========================================================================

    function _requireTime() {
        if (typeof window.TIME_CONSTANTS === 'undefined'
            || typeof window.TIME_CONSTANTS.DEFAULT_YEAR !== 'number') {
            throw new Error('storage.js: time.js must load first (TIME_CONSTANTS missing).');
        }
    }

    function _requireSchema() {
        if (typeof window.createDefaultMasterDataOverride !== 'function') {
            throw new Error(
                'storage.js: storage-schema.js must load first ' +
                '(createDefaultMasterDataOverride missing).'
            );
        }
        if (typeof window.normalizeMasterData !== 'function') {
            throw new Error(
                'storage.js: storage-schema.js must load first ' +
                '(normalizeMasterData missing).'
            );
        }
        if (typeof window.STORAGE_SCHEMA_VERSION !== 'number') {
            throw new Error(
                'storage.js: storage-schema.js must load first ' +
                '(STORAGE_SCHEMA_VERSION missing).'
            );
        }
    }

    function _requireAll() {
        _requireTime();
        _requireSchema();
    }

    // =========================================================================
    // 1. CONFIG
    // =========================================================================

    var STORAGE_CONFIG = Object.freeze({
        STORAGE_KEY: 'stillwaters_master',
        SAVE_DEBOUNCE_MS: 100,
        CROSS_TAB_SYNC_MS: 100
    });

    // Compact JSON before writing to localStorage. Large character/relationship
    // datasets contain repeated keys and values; plain JSON can exceed the
    // browser's small per-origin quota even when the actual information fits.
    // The prefix keeps the format self-identifying and raw legacy JSON remains
    // readable without a migration step.
    var _COMPRESSED_PREFIX = 'SWLZW3:';
    var _PACKED12_PREFIX = 'SWLZW2:';
    var _LEGACY_COMPRESSED_PREFIX = 'SWLZW1:';
    var _MAX_CODES = 1 << 20;

    // SWLZW3: LZW with a large dictionary (codes grow from 9 to 20 bits),
    // packed 15 bits to a character. localStorage quota is counted in UTF-16
    // characters, so base64 (6 useful bits each) and a small dictionary both
    // waste most of it. Characters stay in U+0020..U+801F: no surrogates.
    function _lzwCompress(text) {
        var bytes = new TextEncoder().encode(text);
        var dictionary = new Map();
        var nextCode = 256;
        var width = 9;
        var codeCount = 0;
        var buffer = 0;
        var filled = 0;
        var chars = [];

        function emit(code) {
            for (var bit = width - 1; bit >= 0; bit--) {
                buffer = (buffer << 1) | ((code >> bit) & 1);
                if (++filled === 15) {
                    chars.push(String.fromCharCode(buffer + 32));
                    buffer = 0;
                    filled = 0;
                }
            }
            codeCount++;
        }

        var current = bytes.length ? bytes[0] : -1;
        for (var i = 1; i < bytes.length; i++) {
            var key = current * 256 + bytes[i];
            var found = dictionary.get(key);
            if (found !== undefined) {
                current = found;
                continue;
            }
            emit(current);
            if (nextCode < _MAX_CODES) {
                dictionary.set(key, nextCode++);
                if (nextCode > (1 << width) && width < 20) width++;
            }
            current = bytes[i];
        }
        if (current >= 0) emit(current);
        if (filled) chars.push(String.fromCharCode((buffer << (15 - filled)) + 32));
        return _COMPRESSED_PREFIX + codeCount + ':' + chars.join('');
    }

    function _decodeLzwV3(payload) {
        var separator = payload.indexOf(':', _COMPRESSED_PREFIX.length);
        var codeCount = Number(payload.slice(_COMPRESSED_PREFIX.length, separator));
        if (separator < 0 || !(codeCount >= 0) || Math.floor(codeCount) !== codeCount) {
            throw new Error('Invalid compressed save header.');
        }
        var position = separator + 1;
        var buffer = 0;
        var left = 0;
        var width = 9;

        function read() {
            var code = 0;
            for (var bit = 0; bit < width; bit++) {
                if (!left) {
                    if (position >= payload.length) throw new Error('Invalid compressed save length.');
                    buffer = payload.charCodeAt(position++) - 32;
                    left = 15;
                }
                code = (code << 1) | ((buffer >> --left) & 1);
            }
            return code;
        }

        var dictionary = [];
        for (var i = 0; i < 256; i++) dictionary.push(String.fromCharCode(i));
        var parts = [];
        var previous = '';
        for (var k = 0; k < codeCount; k++) {
            var next = Math.min(256 + k, _MAX_CODES);
            while (next > (1 << width) && width < 20) width++;
            var code = read();
            var entry = dictionary[code];
            if (entry === undefined && k && code === dictionary.length) {
                entry = previous + previous.charAt(0);
            }
            if (entry === undefined) throw new Error('Invalid compressed save data.');
            if (k && dictionary.length < _MAX_CODES) dictionary.push(previous + entry.charAt(0));
            parts.push(entry);
            previous = entry;
        }
        if (position !== payload.length) throw new Error('Invalid compressed save length.');
        var output = parts.join('');
        var decodedBytes = new Uint8Array(output.length);
        for (var n = 0; n < output.length; n++) decodedBytes[n] = output.charCodeAt(n);
        return new TextDecoder().decode(decodedBytes);
    }

    function _decodeLzwV2(payload) {
        var separator = payload.indexOf(':', _PACKED12_PREFIX.length);
        if (separator < 0) throw new Error('Invalid compressed save header.');
        var codeCount = Number(payload.slice(_PACKED12_PREFIX.length, separator));
        if (!isFinite(codeCount) || codeCount < 0 || Math.floor(codeCount) !== codeCount) {
            throw new Error('Invalid compressed save code count.');
        }
        var binary = atob(payload.slice(separator + 1));
        if (binary.length !== Math.ceil(codeCount / 2) * 3) {
            throw new Error('Invalid compressed save length.');
        }
        var dictionary = new Array(4096);
        for (var i = 0; i < 256; i++) dictionary[i] = String.fromCharCode(i);
        var codes = new Array(codeCount);
        for (var j = 0; j < codeCount; j += 2) {
            var offset = (j / 2) * 3;
            var first = (binary.charCodeAt(offset) << 4)
                | (binary.charCodeAt(offset + 1) >>> 4);
            codes[j] = first;
            if (j + 1 < codeCount) {
                codes[j + 1] = ((binary.charCodeAt(offset + 1) & 15) << 8)
                    | binary.charCodeAt(offset + 2);
            }
        }
        if (!codes.length) return '';
        var nextCode = 256;
        var phrase = dictionary[codes[0]];
        if (phrase === undefined) throw new Error('Invalid compressed save header.');
        var output = phrase;
        for (var k = 1; k < codes.length; k++) {
            var code = codes[k];
            var entry = dictionary[code];
            if (entry === undefined && code === nextCode) entry = phrase + phrase.charAt(0);
            if (entry === undefined) throw new Error('Invalid compressed save data.');
            output += entry;
            if (nextCode < 4096) dictionary[nextCode++] = phrase + entry.charAt(0);
            phrase = entry;
        }
        var decodedBytes = new Uint8Array(output.length);
        for (var n = 0; n < output.length; n++) decodedBytes[n] = output.charCodeAt(n);
        return new TextDecoder().decode(decodedBytes);
    }

    function _lzwDecompressV1(payload) {
        var binary = atob(payload.slice(_LEGACY_COMPRESSED_PREFIX.length));
        if (binary.length % 2 !== 0) throw new Error('Invalid compressed save length.');
        var codes = new Array(binary.length / 2);
        for (var i = 0; i < binary.length; i += 2) {
            codes[i / 2] = (binary.charCodeAt(i) << 8) | binary.charCodeAt(i + 1);
        }
        if (!codes.length) return '';
        var dictionary = new Array(65535);
        for (var j = 0; j < 256; j++) dictionary[j] = String.fromCharCode(j);
        var nextCode = 256;
        var phrase = dictionary[codes[0]];
        if (phrase === undefined) throw new Error('Invalid compressed save header.');
        var output = phrase;
        for (var k = 1; k < codes.length; k++) {
            var code = codes[k];
            var entry = dictionary[code];
            if (entry === undefined && code === nextCode) entry = phrase + phrase.charAt(0);
            if (entry === undefined) throw new Error('Invalid compressed save data.');
            output += entry;
            if (nextCode < 65535) dictionary[nextCode++] = phrase + entry.charAt(0);
            phrase = entry;
        }
        var decodedBytes = new Uint8Array(output.length);
        for (var n = 0; n < output.length; n++) decodedBytes[n] = output.charCodeAt(n);
        return new TextDecoder().decode(decodedBytes);
    }

    // The saved world lives in IndexedDB (world-store.js) when the page has
    // prepared it, otherwise in localStorage.
    function _worldStore() {
        return window.WorldStore && window.WorldStore.active() ? window.WorldStore : null;
    }

    function _readStored() {
        var store = _worldStore();
        return store ? store.getItem() : localStorage.getItem(STORAGE_CONFIG.STORAGE_KEY);
    }

    function _writeStored(value) {
        var store = _worldStore();
        if (store) store.setItem(value);
        else localStorage.setItem(STORAGE_CONFIG.STORAGE_KEY, value);
    }

    function _encodeStoredPayload(text) {
        // IndexedDB has no tight quota, so compression would only cost time.
        if (_worldStore()) return text;
        try {
            var compressed = _lzwCompress(text);
            return compressed.length < text.length ? compressed : text;
        } catch (e) {
            return text;
        }
    }

    function _decodeStoredPayload(value) {
        if (typeof value !== 'string') return value;
        if (value.indexOf(_COMPRESSED_PREFIX) === 0) return _decodeLzwV3(value);
        if (value.indexOf(_PACKED12_PREFIX) === 0) return _decodeLzwV2(value);
        if (value.indexOf(_LEGACY_COMPRESSED_PREFIX) === 0) return _lzwDecompressV1(value);
        return value;
    }

    // Envelope-level markers that _performSave strips before serializing.
    // See LEGACY SAVE MARKERS in the header.
    var _MARKER_KEYS = [
        '_legacyEnvelopeLess',
        '_yearCoerced',
        '_preservedUnknownTopLevel'
    ];

    // =========================================================================
    // 2. MODULE STATE
    // =========================================================================

    var _isLoading = false;
    var _isSaving = false;
    var _initializationResult = null;
    var _saveTimeout = null;
    var _forceReloading = false;

    var _isDirty = false;
    var _lastSaveError = null;
    var _crossTabConflict = false;
    // Last storage payload successfully observed by this tab. This is an
    // optimistic stale-write guard; localStorage does not provide CAS.
    var _lastObservedStorageValue = null;
    var _hasObservedStorageValue = false;
    var _allowConflictOverwriteOnce = false;

    function _ensureConflictBanner() {
        if (document.getElementById('crossTabConflictBanner')) return;
        function mount() {
            if (document.getElementById('crossTabConflictBanner') || !document.body) return;
            var banner = document.createElement('section');
            banner.id = 'crossTabConflictBanner';
            banner.setAttribute('role', 'alert');
            banner.setAttribute('aria-live', 'assertive');
            banner.style.cssText = 'display:none;position:sticky;top:0;z-index:10000;padding:12px 16px;background:#5b2b18;color:#fff;border-bottom:2px solid #e6a23c;font:14px/1.45 system-ui,sans-serif;box-shadow:0 3px 12px rgba(0,0,0,.25)';
            banner.innerHTML = '<strong>Another tab changed this save.</strong> This tab has local edits. Choose which copy to keep. <span id="crossTabConflictStatus" role="status"></span><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button type="button" data-conflict-choice="reload">Reload other tab’s version (discard local edits)</button><button type="button" data-conflict-choice="keep-local">Keep this tab’s edits (overwrite stored version)</button></div>';
            banner.addEventListener('click', function(event) {
                var button = event.target.closest('[data-conflict-choice]');
                if (!button) return;
                var status = banner.querySelector('#crossTabConflictStatus');
                var choice = button.getAttribute('data-conflict-choice');
                var result = resolveCrossTabConflict(choice);
                if (result.ok) {
                    banner.style.display = 'none';
                } else if (status) {
                    status.textContent = ' Resolution failed: ' + (result.error || 'unknown error') + '. Your local data has not been intentionally discarded.';
                }
            });
            document.body.insertBefore(banner, document.body.firstChild);
            banner.style.display = _crossTabConflict ? 'block' : 'none';
        }
        if (document.body) mount();
        else document.addEventListener('DOMContentLoaded', mount, { once: true });
    }

    function _setCrossTabConflict(conflicted) {
        _crossTabConflict = conflicted === true;
        try {
            _ensureConflictBanner();
            var banner = document.getElementById('crossTabConflictBanner');
            if (banner) banner.style.display = _crossTabConflict ? 'block' : 'none';
            window.dispatchEvent(new CustomEvent('masterDataConflict', {
                detail: { conflicted: _crossTabConflict, dirty: _isDirty === true }
            }));
        } catch (e) { /* Conflict notification must never break persistence. */ }
    }

    function hasCrossTabConflict() {
        return _crossTabConflict === true;
    }

    // Explicitly choose which copy to keep.
    function resolveCrossTabConflict(choice) {
        if (!_crossTabConflict) return { ok: true, resolved: false };
        if (choice === 'reload') {
            var reloaded = reloadMasterData(true);
            if (reloaded && reloaded.ok) {
                _setCrossTabConflict(false);
                return { ok: true, resolved: true, choice: choice };
            }
            return { ok: false, error: reloaded && reloaded.error ? reloaded.error : 'reload-failed' };
        }
        if (choice === 'keep-local') {
            // Explicit user choice is the only path allowed to overwrite a
            // newer cross-tab payload. The bypass is consumed by one save.
            _allowConflictOverwriteOnce = true;
            if (saveMasterData() !== true) {
                return { ok: false, error: _lastSaveError && _lastSaveError.message ? _lastSaveError.message : 'save-failed' };
            }
            _setCrossTabConflict(false);
            return { ok: true, resolved: true, choice: choice };
        }
        return { ok: false, error: 'invalid-choice' };
    }

    function _emitSaveStatus(status, error) {
        try {
            window.dispatchEvent(new CustomEvent('masterDataSaveStatus', {
                detail: {
                    status: status,
                    dirty: _isDirty === true,
                    error: error ? (error.message || String(error)) : null
                }
            }));
        } catch (e) { /* UI status must never break persistence. */ }
    }

    var _storageListenerAdded = false;
    var _syncTimeout = null;

    // =========================================================================
    // 3. DEFAULT FACTORY
    // =========================================================================

    function createDefaultMasterData() {
        _requireTime();
        _requireSchema();
        return window.createDefaultMasterDataOverride();
    }

    // =========================================================================
    // 4. VALIDATION HELPERS
    // =========================================================================

    function _isMasterDataEnvelope(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
        if (!value.data || typeof value.data !== 'object' || Array.isArray(value.data)) return false;
        return Number.isInteger(value.schemaVersion) && value.schemaVersion > 0;
    }

    function _isEnvelopeLessDataBlob(value) {
        if (!value || typeof value !== 'object') return false;
        return Array.isArray(value.characters) && Array.isArray(value.places);
    }

    /**
     * Extracts the load warnings from a normalized envelope. Reads
     * _yearCoerced (and any future lossy-normalization marker that the
     * load path decides to surface). See WARNINGS ON LOAD in the header.
     *
     * @private
     * @param {Object} envelope
     * @returns {string[]}
     */
    function _collectLoadWarnings(envelope) {
        var warnings = [];
        if (!envelope || typeof envelope !== 'object') return warnings;
        if (envelope._yearCoerced === true) {
            warnings.push(
                'currentYear was invalid and has been reset to the default.'
            );
        }
        if (Array.isArray(envelope._preservedUnknownTopLevel)
            && envelope._preservedUnknownTopLevel.length > 0) {
            warnings.push(
                'Save carries unknown top-level fields: ' +
                envelope._preservedUnknownTopLevel.join(', ') + '.'
            );
        }
        return warnings;
    }

    // =========================================================================
    // 5. SCHEMA MIGRATIONS
    // =========================================================================

    /**
     * Apply explicit, lossless migrations to a parsed persistence envelope.
     *
     * v3 -> v4 introduced placesOfWorship.
     * v4 -> v5 introduced characterBankAccounts and
     * characterFinancialTransactions.
     * v5 -> v6 introduced householdAssets.
     * Each migration adds an empty collection only when the field is absent.
     * Existing records and malformed present values are never overwritten;
     * normalization rejects malformed values rather than discarding them.
     *
     * The returned envelope is a new shallow envelope with a copied data
     * object. The caller persists it only after normalisation succeeds.
     *
     * @private
     * @param {Object} sourceEnvelope
     * @returns {{ envelope: Object, migrated: boolean, fromVersion?: number }}
     */
    function _migrateEnvelope(sourceEnvelope) {
        if (!sourceEnvelope || typeof sourceEnvelope !== 'object'
            || !sourceEnvelope.data || typeof sourceEnvelope.data !== 'object'
            || Array.isArray(sourceEnvelope.data)) {
            throw new Error('storage.js: cannot migrate an invalid persistence envelope.');
        }

        var envelope = Object.assign({}, sourceEnvelope, {
            data: Object.assign({}, sourceEnvelope.data)
        });
        var version = envelope.schemaVersion;
        var migrated = false;
        var originalVersion = version;

        if (version === 3 && window.STORAGE_SCHEMA_VERSION >= 4) {
            if (!Object.prototype.hasOwnProperty.call(envelope.data, 'placesOfWorship')) {
                envelope.data.placesOfWorship = [];
            }
            envelope.schemaVersion = 4;
            version = 4;
            migrated = true;
        }

        if (version === 4 && window.STORAGE_SCHEMA_VERSION >= 5) {
            if (!Object.prototype.hasOwnProperty.call(envelope.data, 'characterBankAccounts')) {
                envelope.data.characterBankAccounts = [];
            }
            if (!Object.prototype.hasOwnProperty.call(envelope.data, 'characterFinancialTransactions')) {
                envelope.data.characterFinancialTransactions = [];
            }
            envelope.schemaVersion = 5;
            version = 5;
            migrated = true;
        }

        if (version === 5 && window.STORAGE_SCHEMA_VERSION >= 6) {
            if (!Object.prototype.hasOwnProperty.call(envelope.data, 'householdAssets')) {
                envelope.data.householdAssets = [];
            }
            envelope.schemaVersion = 6;
            version = 6;
            migrated = true;
        }


        // v6 -> v7: all monetary records now use G. Amounts are deliberately
        // preserved exactly because no exchange-rate history exists. The
        // former code is retained as legacyCurrency for auditability.
        if (version === 6 && window.STORAGE_SCHEMA_VERSION >= 7) {
            function migrateCurrencyRecord(record, field) {
                if (!record || typeof record !== 'object') return;
                var oldCode = record[field];
                if (oldCode == null || String(oldCode).trim() === '') {
                    record[field] = 'G';
                    return;
                }
                oldCode = String(oldCode).trim().toUpperCase();
                if (oldCode !== 'G') record.legacyCurrency = oldCode;
                record[field] = 'G';
            }
            ['characterBankAccounts', 'characterFinancialTransactions',
                'recurringPayments', 'financialTransfers', 'householdAssets']
                .forEach(function (key) {
                    var records = envelope.data[key];
                    if (Array.isArray(records)) records.forEach(function (record) {
                        migrateCurrencyRecord(record, 'currency');
                    });
                });
            if (Array.isArray(envelope.data.enterprises)) {
                envelope.data.enterprises.forEach(function (enterprise) {
                    migrateCurrencyRecord(enterprise, 'valuationCurrency');
                    if (Array.isArray(enterprise && enterprise.valuationHistory)) {
                        enterprise.valuationHistory.forEach(function (entry) {
                            migrateCurrencyRecord(entry, 'currency');
                        });
                    }
                });
            }
            if (Array.isArray(envelope.data.characters)) {
                envelope.data.characters.forEach(function (character) {
                    if (Array.isArray(character && character.employmentHistory)) {
                        character.employmentHistory.forEach(function (record) {
                            if (record) migrateCurrencyRecord(record, 'currency');
                        });
                    }
                });
            }
            envelope.schemaVersion = 7;
            version = 7;
            migrated = true;
        }

        // v7 -> v8: add the durable mortality operation journal. Existing
        // death and resurrection facts remain character-owned and untouched.
        if (version === 7 && window.STORAGE_SCHEMA_VERSION >= 8) {
            if (!Object.prototype.hasOwnProperty.call(envelope.data, 'mortalityOperations')) {
                envelope.data.mortalityOperations = [];
            }
            envelope.schemaVersion = 8;
            version = 8;
            migrated = true;
        }

        // v7 -> v8 adds the mortality operation journal without changing
        // existing character death/resurrection facts.
        if (version === 7 && window.STORAGE_SCHEMA_VERSION >= 8) {
            if (!Object.prototype.hasOwnProperty.call(envelope.data, 'mortalityOperations')) {
                envelope.data.mortalityOperations = [];
            }
            envelope.schemaVersion = 8;
            version = 8;
            migrated = true;
        }

        if (version !== window.STORAGE_SCHEMA_VERSION) {
            throw new Error(
                'storage.js: no migration path from schema version ' + originalVersion +
                ' to ' + window.STORAGE_SCHEMA_VERSION + '.'
            );
        }

        return {
            envelope: envelope,
            migrated: migrated,
            fromVersion: migrated ? originalVersion : undefined
        };
    }

    // =========================================================================
    // 5. LOAD
    // =========================================================================

    /**
     * Loads masterData from localStorage.
     *
     * Outcomes:
     *   { ok: true, source: 'defaults', warnings: [] }  — no storage entry;
     *                                                     defaults installed
     *   { ok: true, source: 'storage', warnings: [...] } — valid data loaded
     *   { ok: false, error: 'corrupt' }                 — parse failure
     *   { ok: false, error: 'schema' }                  — unrecognized shape
     *   { ok: false, error: 'version' }                 — persisted schema
     *                                                     newer than this build
     *   { ok: false, error: 'unknown' }                 — unexpected throw
     *
     * On failure, window.masterData is NOT replaced. The caller decides
     * how to recover.
     *
     * @returns {{ ok: boolean, source?: string, error?: string, warnings?: string[] }}
     */
    function loadMasterData() {
        if (_isLoading) return { ok: false, error: 'in-progress' };
        _isLoading = true;

        try {
            var stored = _readStored();

            if (stored === null) {
                window.masterData = createDefaultMasterData();
                _lastObservedStorageValue = null;
                _hasObservedStorageValue = true;
                _isDirty = false;
                _lastSaveError = null;
                return { ok: true, source: 'defaults', warnings: [] };
            }

            var parsed;
            try {
                parsed = JSON.parse(_decodeStoredPayload(stored));
            } catch (parseError) {
                console.error('storage.js: persisted data is not valid JSON:', parseError);
                return { ok: false, error: 'corrupt' };
            }

            // Identify the incoming shape.
            var envelope;
            var isLegacyEnvelopeLess = false;
            if (_isMasterDataEnvelope(parsed)) {
                envelope = parsed;
            } else if (_isEnvelopeLessDataBlob(parsed)) {
                // Envelope-less blob. Assume current schema for the
                // synthetic label, but MARK it so migration tooling knows
                // the label is a guess. See LEGACY SAVE MARKERS.
                isLegacyEnvelopeLess = true;
                envelope = {
                    schemaVersion: window.STORAGE_SCHEMA_VERSION,
                    data: parsed
                };
            } else {
                console.error('storage.js: persisted data has unrecognized shape');
                return { ok: false, error: 'schema' };
            }

            var migration;
            try {
                migration = _migrateEnvelope(envelope);
                envelope = migration.envelope;
            } catch (migrationError) {
                console.error('storage.js: persisted schema cannot be migrated:', migrationError);
                return {
                    ok: false,
                    error: 'version',
                    message: migrationError.message
                };
            }

            if (isLegacyEnvelopeLess) {
                envelope._legacyEnvelopeLess = true;
            }

            // Normalize before installing anything into the live application.
            // A malformed field therefore cannot leave a half-initialised
            // masterData object behind.
            envelope = window.normalizeMasterData(envelope);

            window.masterData = envelope;
            _lastObservedStorageValue = stored;
            _hasObservedStorageValue = true;
            _isDirty = false;
            _lastSaveError = null;

            var warnings = _collectLoadWarnings(envelope);
            if (migration.migrated) {
                // Write this migrated envelope directly rather than calling
                // saveMasterData(): the latter pulls closure-backed domain
                // state, which may still belong to the previous envelope
                // during a cross-tab reload. localStorage.setItem is atomic,
                // so a failed write leaves the original v3 value intact.
                try {
                    window.masterData.savedAt = new Date().toISOString();
                    var migratedPayload = _encodeStoredPayload(_serializeWithoutMarkers(window.masterData));
                    _writeStored(migratedPayload);
                    _lastObservedStorageValue = migratedPayload;
                    _hasObservedStorageValue = true;
                    _isDirty = false;
                    warnings.push(
                        'Save data was migrated from schema v' +
                        migration.fromVersion + ' to v' +
                        window.STORAGE_SCHEMA_VERSION + '.'
                    );
                } catch (migrationSaveError) {
                    _isDirty = true;
                    _lastSaveError = migrationSaveError;
                    scheduleSave();
                    warnings.push(
                        'Save data was migrated in memory, but the updated save could not be written. ' +
                        'The original stored data has been left intact; persistence will be retried.'
                    );
                }
            }

            return {
                ok: true,
                source: 'storage',
                warnings: warnings
            };
        } catch (e) {
            console.error('storage.js: load failed:', e);
            return { ok: false, error: 'unknown' };
        } finally {
            _isLoading = false;
        }
    }

    // =========================================================================
    // 6. SAVE — SYNCHRONOUS, TRUTHFUL
    // =========================================================================

    /**
     * Serializes the envelope without its load-time markers. Returns the
     * JSON string. Does not mutate the input.
     *
     * See LEGACY SAVE MARKERS in the header.
     *
     * @private
     * @param {Object} envelope
     * @returns {string}
     */
    function _serializeWithoutMarkers(envelope) {
        // Shallow clone the envelope. We do NOT clone the data object;
        // JSON.stringify will handle it. The clone is only to avoid
        // mutating window.masterData when we delete the marker keys.
        var clone = {};
        for (var k in envelope) {
            if (!Object.prototype.hasOwnProperty.call(envelope, k)) continue;
            clone[k] = envelope[k];
        }
        for (var i = 0; i < _MARKER_KEYS.length; i++) {
            delete clone[_MARKER_KEYS[i]];
        }
        return JSON.stringify(clone);
    }

    /**
     * Pulls canonical domain state into masterData.data before
     * serializing. Currently pulls RelationshipState; future
     * closure-backed domains add a pull block here.
     *
     * See DOMAIN STATE PULLING in the header.
     *
     * @private
     */
    function _pullDomainState() {
        if (!window.masterData || !window.masterData.data) return;
        if (!window.RelationshipState) return;

        // RelationshipState holds its records in a closure and does not
        // write to masterData.data directly (its header forbids it).
        // Pull its current snapshot into the save envelope.
        if (typeof window.RelationshipState.snapshot === 'function') {
            if (typeof window.RelationshipState.isInitialized === 'function'
                && window.RelationshipState.isInitialized() !== true) {
                throw new Error('RelationshipState is not synchronized with masterData; refusing to save stale relationship records.');
            }
            window.masterData.data.relationships =
                window.RelationshipState.snapshot();
        }
    }

    /**
     * Performs the synchronous write to localStorage.
     * @private
     * @returns {{ ok: boolean, error?: Error }}
     */
    function _performSave() {
        try {
            if (!window.masterData || !window.masterData.data) {
                return { ok: false, error: new Error('masterData not initialized') };
            }

            // Refuse stale writes if another tab changed storage since this
            // tab last loaded or saved. The explicit keep-local resolution
            // consumes a one-write override; ordinary/debounced saves cannot.
            if (_hasObservedStorageValue && !_allowConflictOverwriteOnce) {
                var currentStoredValue = _readStored();
                var store = _worldStore();
                if (currentStoredValue !== _lastObservedStorageValue || (store && store.isStale())) {
                    _setCrossTabConflict(true);
                    return {
                        ok: false,
                        error: new Error('Another tab changed the stored world. Resolve the cross-tab conflict before saving local changes.')
                    };
                }
            }

            // Pull closure-backed domain state into the save envelope.
            // Without this, RelationshipState's records never reach the
            // serialized blob and are lost on every reload. See DOMAIN
            // STATE PULLING in the header.
            _pullDomainState();

            // Write savedAt onto the live object so subsequent reads of
            // window.masterData see the timestamp. The serialized form
            // includes savedAt (it is not a marker) but strips the
            // load-time markers.
            window.masterData.savedAt = new Date().toISOString();

            var serialized = _serializeWithoutMarkers(window.masterData);
            var storedPayload = _encodeStoredPayload(serialized);

            _writeStored(storedPayload);
            _lastObservedStorageValue = storedPayload;
            _hasObservedStorageValue = true;
            return { ok: true };
        } catch (e) {
            return { ok: false, error: e };
        }
    }

    /**
     * Saves masterData to localStorage immediately.
     *
     * Returns true ONLY if the write to localStorage actually succeeded.
     * Cancels any pending debounced save.
     *
     * Does NOT throw on write failure. Returns false and records the
     * failure in _lastSaveError.
     *
     * @returns {boolean}
     */
    function saveMasterData() {
        if (_saveTimeout !== null) {
            clearTimeout(_saveTimeout);
            _saveTimeout = null;
        }

        if (_isSaving) {
            return false;
        }
        _isSaving = true;
        var result;
        try {
            result = _performSave();
        } finally {
            _isSaving = false;
            _allowConflictOverwriteOnce = false;
        }

        if (result.ok) {
            _isDirty = false;
            _lastSaveError = null;
            _emitSaveStatus('saved', null);
            return true;
        }
        _isDirty = true;
        _lastSaveError = result.error || new Error('unknown save failure');
        console.error('storage.js: save failed:', _lastSaveError);
        _emitSaveStatus('error', _lastSaveError);
        return false;
    }

    function saveMasterDataOrThrow() {
        if (saveMasterData()) return true;
        throw _lastSaveError || new Error('saveMasterData failed');
    }

    function scheduleSave() {
        if (_saveTimeout !== null) clearTimeout(_saveTimeout);
        _emitSaveStatus('pending', null);
        _saveTimeout = setTimeout(function() {
            _saveTimeout = null;
            saveMasterData();
        }, STORAGE_CONFIG.SAVE_DEBOUNCE_MS);
    }

    // A failed debounced write leaves the data dirty. Explicit flush/retry
    // must therefore attempt a write even when no timeout is pending.
    function flushPendingSave() {
        if (_saveTimeout !== null) {
            clearTimeout(_saveTimeout);
            _saveTimeout = null;
        }
        if (!_isDirty) return true;
        return saveMasterData();
    }

    function markDataDirty() {
        _isDirty = true;
        scheduleSave();
    }

    function hasUnsavedChanges() {
        return _isDirty === true;
    }

    function getLastSaveError() {
        return _lastSaveError;
    }

    // =========================================================================
    // 7. RELOAD
    // =========================================================================

    function reloadMasterData(force) {
        if (_forceReloading) return { ok: false, error: 'in-progress' };
        if (_isDirty && force !== true) {
            return { ok: false, error: 'unsaved-changes' };
        }

        _forceReloading = true;
        try {
            return loadMasterData();
        } finally {
            _forceReloading = false;
        }
    }

    function forceReloadData() {
        return reloadMasterData(true);
    }

    // =========================================================================
    // 8. IMPORT
    // =========================================================================

    function importData(onComplete) {
        onComplete = (typeof onComplete === 'function') ? onComplete : function() {};

        var input = document.createElement('input');
        input.type = 'file';
        input.accept = 'application/json';

        input.onchange = function(e) {
            var file = e.target.files && e.target.files[0];
            if (!file) {
                onComplete({ ok: false, error: 'no-file', message: 'No file selected' });
                return;
            }

            var reader = new FileReader();

            reader.onload = function(ev) {
                var result;
                try {
                    result = _processImport(ev.target.result);
                } catch (err) {
                    console.error('storage.js: import pipeline threw:', err);
                    result = {
                        ok: false,
                        error: 'processing-failed',
                        message: err && err.message ? err.message : String(err)
                    };
                }
                onComplete(result);
            };

            reader.onerror = function() {
                onComplete({
                    ok: false,
                    error: 'read-failed',
                    message: 'Error reading file'
                });
            };

            reader.readAsText(file);
        };

        input.click();
    }

    function _processImport(text) {
        var parsed;
        try {
            parsed = JSON.parse(text);
        } catch (err) {
            return { ok: false, error: 'invalid-json', message: err.message };
        }

        var sourceData = null;
        if (parsed && parsed.type === 'master' && parsed.data) {
            sourceData = parsed.data;
        } else if (_isMasterDataEnvelope(parsed)) {
            sourceData = parsed.data;
        } else if (_isEnvelopeLessDataBlob(parsed)) {
            sourceData = parsed;
        }

        if (!sourceData || typeof sourceData !== 'object' || Array.isArray(sourceData)) {
            return {
                ok: false,
                error: 'unknown-format',
                message: 'Unrecognized import format'
            };
        }

        var incomingVersion = (parsed && Number.isInteger(parsed.schemaVersion))
            ? parsed.schemaVersion
            : null;
        var envelope = {
            schemaVersion: incomingVersion === null
                ? window.STORAGE_SCHEMA_VERSION
                : incomingVersion,
            savedAt: new Date().toISOString(),
            data: sourceData
        };

        try {
            envelope = _migrateEnvelope(envelope).envelope;
        } catch (migrationError) {
            return {
                ok: false,
                error: 'version',
                message: migrationError && migrationError.message
                    ? migrationError.message
                    : String(migrationError)
            };
        }

        if (typeof window.validateImportData === 'function') {
            var validation;
            try {
                validation = window.validateImportData(envelope);
            } catch (validatorError) {
                return {
                    ok: false,
                    error: 'validation-failed',
                    message: 'Import validation threw: ' +
                        (validatorError && validatorError.message
                            ? validatorError.message
                            : String(validatorError))
                };
            }
            if (!validation || validation.isValid !== true) {
                var errors = validation && Array.isArray(validation.errors)
                    ? validation.errors
                    : [];
                return {
                    ok: false,
                    error: 'validation-failed',
                    message: 'Import validation failed: ' +
                        errors.slice(0, 5).join('; ') +
                        (errors.length > 5 ? ' (and more)' : '')
                };
            }
        } else {
            return {
                ok: false,
                error: 'validator-missing',
                message: 'validation.js must be loaded to import data'
            };
        }

        // Normalize only after validating the unmodified import payload.
        try {
            envelope = window.normalizeMasterData(envelope);
        } catch (normalizeError) {
            return {
                ok: false,
                error: 'normalization-failed',
                message: normalizeError && normalizeError.message
                    ? normalizeError.message : String(normalizeError)
            };
        }

        // Never replace a working in-memory dataset while it contains
        // unsaved edits. Persist those first or leave the import untouched.
        if (_isDirty && !flushPendingSave()) {
            return {
                ok: false,
                error: 'unsaved-changes',
                message: 'The current data could not be saved. Import was cancelled to protect those changes.'
            };
        }

        var prior = window.masterData;
        var priorDirty = _isDirty;
        window.masterData = envelope;
        try {
            if (window.RelationshipState
                && typeof window.RelationshipState.reload === 'function') {
                window.RelationshipState.reload();
                if (window.RelationshipState.isInitialized
                    && window.RelationshipState.isInitialized() !== true) {
                    throw new Error('Imported relationship records could not be loaded.');
                }
            }
        } catch (relationshipError) {
            window.masterData = prior;
            if (window.RelationshipState && typeof window.RelationshipState.reload === 'function') {
                window.RelationshipState.reload();
            }
            return { ok: false, error: 'relationship-state-failed', message: relationshipError.message };
        }
        _isDirty = true;

        var saveOk = saveMasterData();

        if (!saveOk) {
            window.masterData = prior;
            if (window.RelationshipState && typeof window.RelationshipState.reload === 'function') {
                window.RelationshipState.reload();
            }
            _isDirty = priorDirty;
            if (_isDirty) scheduleSave();
            _emitSaveStatus(_isDirty ? 'pending' : 'error', _lastSaveError);
            return {
                ok: false,
                error: 'save-failed',
                message: 'Imported data could not be saved to storage: ' +
                    (_lastSaveError && _lastSaveError.message
                        ? _lastSaveError.message
                        : 'unknown')
            };
        }

        _emitSaveStatus('saved', null);
        _invalidateAccessorCaches();
        try {
            window.dispatchEvent(new CustomEvent('masterDataUpdated', {
                detail: { source: 'import' }
            }));
        } catch (eventError) {
            console.warn('storage.js: imported data installed, but update notification failed:', eventError);
        }

        var charCount = Array.isArray(envelope.data.characters)
            ? envelope.data.characters.length
            : 0;

        return { ok: true, charCount: charCount };
    }

    /**
     * Import an already-read JSON string through the same validated,
     * transactional pipeline used by the file-picker importer.
     *
     * @param {string} text
     * @returns {{ok:boolean,error?:string,message?:string,charCount?:number}}
     */
    function importMasterDataText(text) {
        if (typeof text !== 'string' || !text.trim()) {
            return { ok: false, error: 'empty-import', message: 'The selected file is empty.' };
        }
        return _processImport(text);
    }

    // =========================================================================
    // 9. RESET
    // =========================================================================

    function resetMasterData() {
        // A reset must not discard edits that have not reached storage.
        // Flush them first; if that fails, leave the current dataset intact.
        if (_isDirty && !flushPendingSave()) {
            return {
                ok: false,
                error: _lastSaveError && _lastSaveError.message
                    ? _lastSaveError.message
                    : 'unsaved-changes'
            };
        }
        var prior = window.masterData;

        try {
            window.masterData = createDefaultMasterData();
            if (window.RelationshipState && typeof window.RelationshipState.replaceAll === 'function') {
                window.RelationshipState.replaceAll([]);
            }
            _isDirty = true;

            var saved = saveMasterData();
            if (!saved) {
                window.masterData = prior;
                if (window.RelationshipState && typeof window.RelationshipState.reload === 'function') {
                    window.RelationshipState.reload();
                }
                _isDirty = false;
                return {
                    ok: false,
                    error: _lastSaveError && _lastSaveError.message
                        ? _lastSaveError.message
                        : 'save-failed'
                };
            }

            _invalidateAccessorCaches();
            try {
                window.dispatchEvent(new CustomEvent('masterDataUpdated', {
                    detail: { source: 'reset' }
                }));
            } catch (eventError) {
                console.warn('storage.js: reset completed, but update notification failed:', eventError);
            }

            return { ok: true };
        } catch (e) {
            console.error('storage.js: reset failed:', e);
            window.masterData = prior;
            if (window.RelationshipState && typeof window.RelationshipState.reload === 'function') {
                window.RelationshipState.reload();
            }
            _isDirty = false;
            return { ok: false, error: 'unknown' };
        }
    }

    // =========================================================================
    // 10. CROSS-TAB SYNC
    // =========================================================================

    function initCrossTabSync() {
        if (_storageListenerAdded) return;
        _storageListenerAdded = true;

        // A database write can fail after saveMasterData() has returned.
        var store = _worldStore();
        if (store) {
            store.onError(function(error) {
                _isDirty = true;
                _lastSaveError = error;
                _lastObservedStorageValue = store.getItem();
                _emitSaveStatus('error', error);
            });
        }

        function onStoredChange() {
            if (_syncTimeout !== null) clearTimeout(_syncTimeout);

            _syncTimeout = setTimeout(function() {
                _syncTimeout = null;

                if (_isDirty) {
                    _setCrossTabConflict(true);
                    console.warn(
                        'storage.js: another tab updated storage while this tab has unsaved changes. ' +
                        'Conflict recorded; choose reload or keep-local to resolve.'
                    );
                    return;
                }

                var result = loadMasterData();
                if (result.ok) {
                    _invalidateAccessorCaches();

                    // The reload touched storage and succeeded; the last
                    // storage-touching operation is a success, not a
                    // failure. Clear any stale error from a prior save.
                    _lastSaveError = null;

                    try {
                        _setCrossTabConflict(false);
                        window.dispatchEvent(new CustomEvent('masterDataUpdated', {
                            detail: {
                                source: 'cross-tab',
                                warnings: result.warnings || []
                            }
                        }));
                    } catch (evtErr) { /* ignore */ }
                } else {
                    console.warn('storage.js: cross-tab reload failed:', result.error);
                }
            }, STORAGE_CONFIG.CROSS_TAB_SYNC_MS);
        }

        window.addEventListener('storage', function(e) {
            if (e.key === STORAGE_CONFIG.STORAGE_KEY && !_worldStore()) onStoredChange();
        });
        window.addEventListener('worldStoreChanged', onStoredChange);
    }

    // =========================================================================
    // 11. CACHE INVALIDATION HELPER
    // =========================================================================

    function _invalidateAccessorCaches() {
        if (typeof window.invalidateAccessorCaches === 'function') {
            window.invalidateAccessorCaches();
        }
    }

    // =========================================================================
    // 12. INITIALIZATION
    // =========================================================================

    function initialize() {
        // world-boot initializes storage before loading deferred domain
        // scripts. Page-level boot handlers may call this again for
        // compatibility; never reload the world after domain state has
        // hydrated from the first successful initialization.
        if (_initializationResult && _initializationResult.ok === true) {
            return _initializationResult;
        }
        _requireAll();
        var result = loadMasterData();
        if (result && result.ok === true) {
            initCrossTabSync();
            _initializationResult = result;
        }
        return result;
    }

    // =========================================================================
    // 13. EXPORTS
    // =========================================================================

    window.STORAGE_CONFIG = STORAGE_CONFIG;

    window.createDefaultMasterData = createDefaultMasterData;

    // Load / save
    window.loadMasterData = loadMasterData;
    window.reloadMasterData = reloadMasterData;
    window.forceReloadData = forceReloadData; // deprecated alias
    window.saveMasterData = saveMasterData;   // synchronous, returns boolean
    window.saveMasterDataOrThrow = saveMasterDataOrThrow; // synchronous, throws
    window.scheduleSave = scheduleSave;       // debounced, non-claiming
    window.flushPendingSave = flushPendingSave;

    // Dirty state
    window.markDataDirty = markDataDirty;
    window.hasUnsavedChanges = hasUnsavedChanges;
    window.hasCrossTabConflict = hasCrossTabConflict;
    window.resolveCrossTabConflict = resolveCrossTabConflict;
    window.getLastSaveError = getLastSaveError;

    // Import / reset
    window.importData = importData;
    window.importMasterDataText = importMasterDataText;
    window.resetMasterData = resetMasterData;

    // Explicit initialization entry point.
    window.initializeStorage = initialize;

})();
