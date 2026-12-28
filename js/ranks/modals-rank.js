/**
 * =============================================================================
 * STILL WATERS - RANK MODALS (modals-rank.js)
 * =============================================================================
 *
 * LOCATION: js/ranks/modals-rank.js
 *
 * All modals for the rank domain. Presentation only.
 *
 * EXPORTED FUNCTIONS:
 *   - RankModals.openCreateRankModal(options)
 *   - RankModals.openEditRankModal(rankId, options)
 *   - RankModals.openAssignRankModal(options)
 *   - RankModals.openRankDetailsModal(rankId, options)
 *
 * This file:
 *   - renders create / edit / assign / details modals for ranks
 *   - reads via RankQueries, RankState, CharacterState
 *   - writes via RankCommands only
 *   - calls RankCommands.persist() exactly once per successful write
 *
 * This file does NOT:
 *   - touch rank or character state directly
 *   - re-derive policy (validation, salary, numbering) — those live in
 *     RankRules and the command layer
 *   - read character.relationships, character.professions, or any other
 *     embedded domain container directly — those come off the projection
 *
 * INHERITANCE UX (2026-11 revision):
 *   The inheritance fields were renamed and re-hinted so the modal reads
 *   in the direction the user thinks, not the direction the record stores.
 *
 *   The record fields are:
 *     inheritanceSource: 'none' | 'parent' | 'spouse'
 *     sourceRankId:      <id of another rank> | null
 *
 *   Read as a sentence, the record means: "THIS rank is inherited by the
 *   [parent | spouse] of the holder of [sourceRankId]." The dependency
 *   runs from this rank to its source.
 *
 *   The user's mental model is the opposite direction: "I'm setting up
 *   King — what does King pass down?" They expect to configure "the
 *   SOURCE rank passes THIS rank to X." Same relationship, opposite
 *   arrow.
 *
 *   The modal now reads in the user's direction:
 *
 *     This rank is inherited by…        [ Nobody / Children / Spouse ]
 *     …the holder of this rank          [ <source rank> ]
 *
 *   Which reads as a single sentence: "This rank is inherited by the
 *   children of the holder of King." The user sees the King → Prince
 *   relationship from the Prince side, spelled out unambiguously.
 *
 *   The option labels inside the dropdown were rewritten from
 *   None / Parent / Spouse to full sentences, the field labels were
 *   rewritten from "Inheritance source" / "Source rank" to the
 *   sentence fragments above, and a live hint under each dropdown
 *   spells out the selected relationship with a concrete example.
 *
 *   The Rank Details modal's "Inheritance source / Parent rank / Source
 *   rank" rows were collapsed into a single "Inheritance" row that
 *   reads as a sentence.
 *
 * MODAL CALLBACK API (from modals-core.js):
 *   openModal(options) returns { element, close }.
 *
 *   The CALLBACKS receive the modal DOM element, NOT the handle:
 *
 *     onMount(root)      // root is the modal DOM element
 *     onOpen(root)       // alias for onMount
 *     onConfirm(root)    // root is the modal DOM element
 *     onCancel(root)     // root is the modal DOM element
 *
 *   Inside the callbacks, use `root.querySelector('#id')` for scoped
 *   input reads. Do NOT use `root.element.querySelector(...)` — the
 *   argument is already the DOM element, not a `{ element }` wrapper.
 *
 * MODAL INPUT READS:
 *   Every modal reads its inputs via root.querySelector('#id'), NOT
 *   document.getElementById('#id'). The modal-scoped read is required
 *   because two rank modals can be open simultaneously (the modal
 *   stack allows it).
 *
 *   The helpers _readValue, _readChecked, _readNumber all take a root
 *   element (the modal) as their first argument.
 *
 * DEPENDENCIES (REQUIRED, must load first):
 *   - modals-core.js        (openModal, closeTopModal)
 *   - icons.js              (Icons)
 *   - formatting.js         (escapeHtml)
 *   - ui.js                 (showToast)
 *   - rank-constants.js     (RANK_LEVELS, AVAILABLE_SYMBOLS, DEFAULT_RANK,
 *                            NUMBERING_TYPE, NUMBERING_GROUP,
 *                            INHERITANCE_SOURCE)
 *   - rank-rules.js         (RankRules)
 *   - rank-state.js         (RankState)
 *   - rank-queries.js       (RankQueries)
 *   - rank-commands.js      (RankCommands)
 *   - character-state.js    (CharacterState)
 *   - time.js               (getCurrentYear, calculateAge)
 *
 * DEPENDENCIES (OPTIONAL, used only if present):
 *   - _showToast — deprecated alias; ui.js still exports it, but
 *                  showToast is the primary name.
 *
 * INLINE STYLES (KNOWN DEFERRAL):
 *   This file uses inline style attributes for layout. The general
 *   policy across the tree is classes-only; the exceptions here are a
 *   known deferral documented in the rank-doc's Known Deferrals section.
 *   The .modal* + .form-* CSS in common.css gives the modal shell and
 *   form primitives their styling; the inline styles here are layout
 *   inside the body.
 *
 * ICON POLICY: No emojis. Icons come from icons.js via Icons.NAME. No
 * inline Unicode glyphs in buttons, badges, or select options.
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision (2026-11 inheritance UX):
 *     - Field label "Inheritance" → "This rank is inherited by…"
 *     - Field label "Source rank" → "…the holder of this rank"
 *     - Option labels replaced with full sentences
 *     - Added live hint under each inheritance dropdown that updates
 *       on change and spells out the selected relationship with a
 *       concrete example (King → Prince / King → Queen Consort)
 *     - Added _inheritanceHintText(mode) helper
 *     - Rank Details modal: collapsed "Inheritance source / Parent
 *       rank / Source rank" into a single sentence row "Inheritance"
 *     - No behavioural change to any command. No public signature change.
 *   Previous revision (Phase 8.1):
 *     - Every onMount / onOpen / onConfirm callback now uses the
 *       parameter directly as the root element. Previously every
 *       callback declared `var root = modal.element;` which was always
 *       undefined because modals-core.js passes the DOM element, not
 *       a `{ element }` handle.
 *   Phase 8:
 *     - openAssignRankModal::onConfirm no longer shadows the outer
 *       `options` parameter with a local `var options`.
 *     - _readValue, _readChecked, _readNumber now take a root element
 *       as their first argument.
 *     - _escapeHtml deleted. formatting.js is now REQUIRED.
 *     - ui.js promoted to REQUIRED.
 *     - DEFAULT_SYMBOL derived from window.DEFAULT_RANK.symbol at load.
 *     - _buildPriorityOptions no longer falls back to [1, 2, 3, 4, 5].
 *     - Enum dropdowns read from window.NUMBERING_TYPE etc.
 * =============================================================================
 */

(function () {
    'use strict';

    // =========================================================================
    // 1. HARD DEPENDENCY CHECK
    // =========================================================================

    var REQUIRED = [
        ['openModal',       'modals-core.js'],
        ['closeTopModal',   'modals-core.js'],
        ['Icons',           'icons.js'],
        ['escapeHtml',      'formatting.js'],
        ['showToast',       'ui.js'],
        ['RankState',       'rank-state.js'],
        ['RankRules',       'rank-rules.js'],
        ['RankQueries',     'rank-queries.js'],
        ['RankCommands',    'rank-commands.js'],
        ['CharacterState',  'character-state.js'],
        ['getCurrentYear',  'time.js'],
        ['RANK_LEVELS',     'rank-constants.js'],
        ['AVAILABLE_SYMBOLS', 'rank-constants.js'],
        ['DEFAULT_RANK',    'rank-constants.js'],
        ['NUMBERING_TYPE',  'rank-constants.js'],
        ['NUMBERING_GROUP', 'rank-constants.js'],
        ['INHERITANCE_SOURCE', 'rank-constants.js']
    ];
    for (var _i = 0; _i < REQUIRED.length; _i++) {
        if (typeof window[REQUIRED[_i][0]] === 'undefined') {
            throw new Error(
                'modals-rank.js requires ' + REQUIRED[_i][1] +
                ' (' + REQUIRED[_i][0] + ').'
            );
        }
    }

    var RS = window.RankState;
    var RR = window.RankRules;
    var RQ = window.RankQueries;
    var RC = window.RankCommands;
    var CS = window.CharacterState;

    // =========================================================================
    // 2. PRESENTATION HELPERS
    // =========================================================================

    function _hasId(v) {
        return typeof v === 'string' && v.length > 0;
    }

    function _isMissing(v) {
        return v === undefined || v === null;
    }

    function _esc(v) {
        return window.escapeHtml(_isMissing(v) ? '' : String(v));
    }

    function _icon(name) {
        if (!window.Icons || typeof window.Icons[name] !== 'string') {
            throw new Error('modals-rank.js: unknown icon "' + name + '".');
        }
        return window.Icons[name];
    }

    function _iconSpan(name) {
        return '<span class="icon-inline">' + _icon(name) + '</span>';
    }

    /**
     * Shows a toast. Prefers _showToast (deprecated alias) for backward
     * compatibility, falls back to showToast (primary export).
     */
    function _toast(message, type) {
        if (typeof window._showToast === 'function') {
            window._showToast(message, type || 'info');
            return;
        }
        if (typeof window.showToast === 'function') {
            window.showToast(message, type || 'info');
            return;
        }
        throw new Error(
            'modals-rank.js: _toast called without a toast helper. ' +
            'ui.js must be loaded before modals-rank.js. Message: ' + message
        );
    }

    function _displayName(character) {
        if (!character) return '';
        var name = typeof character.name === 'string' ? character.name : '';
        var surname = typeof character.surname === 'string' ? character.surname : '';
        return (name + ' ' + surname).trim();
    }

    function _currentYear() {
        return window.getCurrentYear();
    }

    function _ageOf(character) {
        if (!character) return null;
        if (typeof window.calculateAge !== 'function') return null;
        return window.calculateAge(
            character.birthYear,
            character.isDeceased === true,
            character.deathYear
        );
    }

    // =========================================================================
    // 2b. MODAL-SCOPED INPUT READERS
    // =========================================================================

    function _readValue(root, id) {
        if (!root) return '';
        var el = root.querySelector('#' + id);
        return el ? el.value : '';
    }

    function _readChecked(root, id) {
        if (!root) return false;
        var el = root.querySelector('#' + id);
        return el ? el.checked === true : false;
    }

    function _readNumber(root, id, fallback) {
        var raw = _readValue(root, id);
        if (raw === '') return fallback;
        var n = Number(raw);
        return Number.isFinite(n) ? n : fallback;
    }

    // =========================================================================
    // 3. SHARED OPTION BUILDERS
    // =========================================================================

    var DEFAULT_SYMBOL = (window.DEFAULT_RANK && window.DEFAULT_RANK.symbol) || '⟡';

    function _getSymbols() {
        var s = window.AVAILABLE_SYMBOLS;
        if (Array.isArray(s) && s.length > 0) return s;
        return [DEFAULT_SYMBOL];
    }

    function _buildSymbolOptions(selected) {
        var symbols = _getSymbols();
        var html = '';
        for (var i = 0; i < symbols.length; i++) {
            var sym = symbols[i];
            var sel = sym === selected ? ' selected' : '';
            html += '<option value="' + _esc(sym) + '"' + sel + '>' +
                _esc(sym) + '</option>';
        }
        return html;
    }

    function _buildPriorityOptions(selected) {
        var levels = window.RANK_LEVELS;
        var keys = Object.keys(levels).map(function (k) { return parseInt(k, 10); })
            .filter(function (n) { return Number.isFinite(n); })
            .sort(function (a, b) { return a - b; });
        var html = '';
        for (var i = 0; i < keys.length; i++) {
            var p = keys[i];
            var lvl = levels[p] || {};
            var sel = p === selected ? ' selected' : '';
            html += '<option value="' + _esc(p) + '"' + sel + '>' +
                _esc(lvl.name || ('Level ' + p)) +
                '</option>';
        }
        return html;
    }

    function _buildGenderOptions(selected) {
        var opts = [
            { id: 'either', label: 'Either' },
            { id: 'male', label: 'Male only' },
            { id: 'female', label: 'Female only' }
        ];
        var html = '';
        for (var i = 0; i < opts.length; i++) {
            var sel = opts[i].id === selected ? ' selected' : '';
            html += '<option value="' + opts[i].id + '"' + sel + '>' +
                opts[i].label + '</option>';
        }
        return html;
    }

    function _buildNumberingTypeOptions(selected) {
        var types = window.NUMBERING_TYPE
            || { REIGN: 'reign', ORDINAL: 'ordinal', ROMAN: 'roman' };
        var opts = [
            { id: types.REIGN,   label: 'Reign (I, II, III...)' },
            { id: types.ORDINAL, label: 'Ordinal (1st, 2nd, 3rd...)' },
            { id: types.ROMAN,   label: 'Roman (I, II, III...)' }
        ];
        var html = '';
        for (var i = 0; i < opts.length; i++) {
            var sel = opts[i].id === selected ? ' selected' : '';
            html += '<option value="' + _esc(opts[i].id) + '"' + sel + '>' +
                _esc(opts[i].label) + '</option>';
        }
        return html;
    }

    function _buildNumberingGroupOptions(selected) {
        var groups = window.NUMBERING_GROUP
            || { GLOBAL: 'global', PARENT: 'parent', SPOUSE: 'spouse', SOURCE: 'source' };
        var opts = [
            { id: groups.GLOBAL, label: 'Global (all holders share one sequence)' },
            { id: groups.PARENT, label: 'By parent' },
            { id: groups.SPOUSE, label: 'By spouse' },
            { id: groups.SOURCE, label: 'By inheritance source' }
        ];
        var html = '';
        for (var i = 0; i < opts.length; i++) {
            var sel = opts[i].id === selected ? ' selected' : '';
            html += '<option value="' + _esc(opts[i].id) + '"' + sel + '>' +
                _esc(opts[i].label) + '</option>';
        }
        return html;
    }

    /**
     * Inheritance-source dropdown options.
     *
     * The labels describe WHO inherits THIS rank — the direction the user
     * is thinking. "The children of another rank's holder" reads as the
     * continuation of the field label "This rank is inherited by…".
     */
    function _buildInheritanceSourceOptions(selected) {
        var sources = window.INHERITANCE_SOURCE
            || { NONE: 'none', PARENT: 'parent', SPOUSE: 'spouse' };
        var opts = [
            { id: sources.NONE,   label: 'Nobody — it is held directly' },
            { id: sources.PARENT, label: 'The children of another rank\'s holder' },
            { id: sources.SPOUSE, label: 'The spouse of another rank\'s holder' }
        ];
        var html = '';
        for (var i = 0; i < opts.length; i++) {
            var sel = opts[i].id === selected ? ' selected' : '';
            html += '<option value="' + _esc(opts[i].id) + '"' + sel + '>' +
                _esc(opts[i].label) + '</option>';
        }
        return html;
    }

    /**
     * Helper text shown under "This rank is inherited by…".
     *
     * One sentence per mode, written in the direction the user is
     * thinking: "when someone holds the source rank, X inherits this
     * rank." Not "this rank declares its source." The example makes
     * the direction concrete (King → Prince / King → Queen Consort).
     */
    function _inheritanceHintText(mode) {
        if (mode === 'parent') {
            return 'When someone holds the source rank, their children ' +
                'inherit this rank. Example: King (source) → Prince (this rank).';
        }
        if (mode === 'spouse') {
            return 'When someone holds the source rank, their active spouse ' +
                'inherits this rank. Example: King (source) → Queen Consort ' +
                '(this rank).';
        }
        return 'This rank is granted directly. It does not pass to anyone.';
    }

    function _buildRankOptions(selectedId, options) {
        options = options || {};
        var excludeIds = options.excludeIds || {};
        var includeEmpty = options.includeEmpty !== false;
        var ranks = RQ.getAllRanks();
        ranks.sort(function (a, b) {
            var ap = typeof a.priority === 'number' ? a.priority : 999;
            var bp = typeof b.priority === 'number' ? b.priority : 999;
            if (ap !== bp) return ap - bp;
            return String(a.name || '').localeCompare(String(b.name || ''));
        });

        var html = '';
        if (includeEmpty) {
            html += '<option value="">— none —</option>';
        }
        for (var i = 0; i < ranks.length; i++) {
            var r = ranks[i];
            if (excludeIds[r.id]) continue;
            var sel = r.id === selectedId ? ' selected' : '';
            html += '<option value="' + _esc(r.id) + '"' + sel + '>' +
                _esc((r.symbol || DEFAULT_SYMBOL) + ' ' + (r.name || '')) +
                '</option>';
        }
        return html;
    }

    // =========================================================================
    // 4. CREATE RANK MODAL
    // =========================================================================

    function openCreateRankModal(options) {
        options = options || {};

        var content =
            '<div class="form-group" style="margin-bottom:12px;">' +
                '<label class="form-label">Rank name *</label>' +
                '<input type="text" id="rankName" value="New Rank" ' +
                'class="form-input" style="width:100%;">' +
            '</div>' +

            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px;">' +
                '<div>' +
                    '<label class="form-label">Level</label>' +
                    '<select id="rankPriority" class="form-input" style="width:100%;">' +
                        _buildPriorityOptions(4) +
                    '</select>' +
                '</div>' +
                '<div>' +
                    '<label class="form-label">Symbol</label>' +
                    '<select id="rankSymbol" class="form-input" style="width:100%;">' +
                        _buildSymbolOptions(DEFAULT_SYMBOL) +
                    '</select>' +
                '</div>' +
            '</div>' +

            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px;">' +
                '<div>' +
                    '<label class="form-label">Gender restriction</label>' +
                    '<select id="rankGender" class="form-input" style="width:100%;">' +
                        _buildGenderOptions('either') +
                    '</select>' +
                '</div>' +
                '<div>' +
                    '<label class="form-label">Parent rank</label>' +
                    '<select id="rankParent" class="form-input" style="width:100%;">' +
                        _buildRankOptions(null, { includeEmpty: true }) +
                    '</select>' +
                '</div>' +
            '</div>' +

            '<div class="form-checkbox-row" style="margin-bottom:8px;">' +
                '<label class="form-checkbox">' +
                    '<input type="checkbox" id="rankNumbered">' +
                    '<span>Numbered</span>' +
                '</label>' +
            '</div>' +

            '<div id="rankNumberingFields" style="display:none;padding:10px;background:var(--bg3);border-radius:6px;margin-bottom:12px;">' +
                '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">' +
                    '<div>' +
                        '<label class="form-label">Numbering style</label>' +
                        '<select id="rankNumberingType" class="form-input" style="width:100%;">' +
                            _buildNumberingTypeOptions('reign') +
                        '</select>' +
                    '</div>' +
                    '<div>' +
                        '<label class="form-label">Numbering group</label>' +
                        '<select id="rankNumberingGroup" class="form-input" style="width:100%;">' +
                            _buildNumberingGroupOptions('global') +
                        '</select>' +
                    '</div>' +
                '</div>' +
                '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">' +
                    '<div>' +
                        '<label class="form-label">Prefix</label>' +
                        '<input type="text" id="rankNumberingPrefix" value="" ' +
                        'class="form-input" style="width:100%;">' +
                    '</div>' +
                    '<div>' +
                        '<label class="form-label">Suffix</label>' +
                        '<input type="text" id="rankNumberingSuffix" value="" ' +
                        'class="form-input" style="width:100%;">' +
                    '</div>' +
                '</div>' +
            '</div>' +

            '<div class="form-checkbox-row" style="margin-bottom:8px;">' +
                '<label class="form-checkbox">' +
                    '<input type="checkbox" id="rankDeprecateOnDeath">' +
                    '<span>Deprecate on death</span>' +
                '</label>' +
            '</div>' +

            '<div class="form-checkbox-row" style="margin-bottom:8px;">' +
                '<label class="form-checkbox">' +
                    '<input type="checkbox" id="rankAllowsMultipleSpouses">' +
                    '<span>Allows multiple spouses</span>' +
                '</label>' +
            '</div>' +

            '<div class="form-group" style="margin-bottom:8px;">' +
                '<label class="form-label">This rank is inherited by…</label>' +
                '<select id="rankInheritanceSource" class="form-input" style="width:100%;">' +
                    _buildInheritanceSourceOptions('none') +
                '</select>' +
                '<small id="rankInheritanceHint" class="form-hint" ' +
                    'style="display:block;margin-top:4px;font-size:0.55rem;color:var(--dim);">' +
                    _esc(_inheritanceHintText('none')) +
                '</small>' +
            '</div>' +

            '<div id="rankSourceRankField" style="display:none;margin-bottom:12px;">' +
                '<label class="form-label">…the holder of this rank</label>' +
                '<select id="rankSourceRankId" class="form-input" style="width:100%;">' +
                    _buildRankOptions(null, { includeEmpty: true }) +
                '</select>' +
                '<small class="form-hint" ' +
                    'style="display:block;margin-top:4px;font-size:0.55rem;color:var(--dim);">' +
                    'The rank that triggers this inheritance. ' +
                    'Choosing "King" means: when someone becomes King, ' +
                    'the eligible relative receives this rank.' +
                '</small>' +
            '</div>' +

            '<div class="form-checkbox-row" style="margin-bottom:8px;">' +
                '<label class="form-checkbox">' +
                    '<input type="checkbox" id="rankCustomSurname">' +
                    '<span>Custom surname rule</span>' +
                '</label>' +
            '</div>' +

            '<div id="rankSurnameFields" style="display:none;padding:10px;background:var(--bg3);border-radius:6px;margin-bottom:12px;">' +
                '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">' +
                    '<div>' +
                        '<label class="form-label">Connector</label>' +
                        '<input type="text" id="rankSurnameConnector" value="of" ' +
                        'class="form-input" style="width:100%;">' +
                    '</div>' +
                    '<div>' +
                        '<label class="form-label">Prefix</label>' +
                        '<input type="text" id="rankSurnamePrefix" value="" ' +
                        'class="form-input" style="width:100%;">' +
                    '</div>' +
                    '<div>' +
                        '<label class="form-label">Suffix</label>' +
                        '<input type="text" id="rankSurnameSuffix" value="" ' +
                        'class="form-input" style="width:100%;">' +
                    '</div>' +
                '</div>' +
            '</div>';

        return window.openModal({
            titleHtml: _esc(options.title || 'Create Rank'),
            contentHtml: content,
            confirmText: 'Create',
            cancelText: 'Cancel',
            onOpen: function (root) {
                var numbered = root.querySelector('#rankNumbered');
                var numberingFields = root.querySelector('#rankNumberingFields');
                if (numbered && numberingFields) {
                    numbered.addEventListener('change', function () {
                        numberingFields.style.display = this.checked ? 'block' : 'none';
                    });
                }

                var surname = root.querySelector('#rankCustomSurname');
                var surnameFields = root.querySelector('#rankSurnameFields');
                if (surname && surnameFields) {
                    surname.addEventListener('change', function () {
                        surnameFields.style.display = this.checked ? 'block' : 'none';
                    });
                }

                var inher = root.querySelector('#rankInheritanceSource');
                var sourceRankField = root.querySelector('#rankSourceRankField');
                var inherHint = root.querySelector('#rankInheritanceHint');
                if (inher && sourceRankField) {
                    inher.addEventListener('change', function () {
                        var v = this.value;
                        sourceRankField.style.display =
                            v === 'none' ? 'none' : 'block';
                        if (inherHint) {
                            inherHint.textContent = _inheritanceHintText(v);
                        }
                    });
                }

                var nameInput = root.querySelector('#rankName');
                if (nameInput) {
                    nameInput.focus();
                    nameInput.select();
                }
            },
            onConfirm: function (root) {
                var numbered = _readChecked(root, 'rankNumbered');
                var inheritanceSource = _readValue(root, 'rankInheritanceSource') || 'none';
                var sourceRankId = inheritanceSource === 'none'
                    ? null
                    : (_readValue(root, 'rankSourceRankId') || null);
                var customSurname = _readChecked(root, 'rankCustomSurname');

                var rankData = {
                    name: _readValue(root, 'rankName'),
                    priority: _readNumber(root, 'rankPriority', 4),
                    symbol: _readValue(root, 'rankSymbol') || DEFAULT_SYMBOL,
                    genderRestriction: _readValue(root, 'rankGender') || 'either',
                    parentRankId: _readValue(root, 'rankParent') || null,
                    numbered: numbered,
                    numberingType: numbered
                        ? (_readValue(root, 'rankNumberingType') || 'reign')
                        : 'reign',
                    numberingGroup: numbered
                        ? (_readValue(root, 'rankNumberingGroup') || 'global')
                        : 'global',
                    numberingPrefix: numbered
                        ? _readValue(root, 'rankNumberingPrefix')
                        : '',
                    numberingSuffix: numbered
                        ? _readValue(root, 'rankNumberingSuffix')
                        : '',
                    deprecateOnDeath: _readChecked(root, 'rankDeprecateOnDeath'),
                    allowsMultipleSpouses: _readChecked(root, 'rankAllowsMultipleSpouses'),
                    inheritanceSource: inheritanceSource,
                    sourceRankId: sourceRankId,
                    customSurnameRule: customSurname,
                    surnameConnector: customSurname
                        ? _readValue(root, 'rankSurnameConnector')
                        : 'of',
                    surnamePrefix: customSurname
                        ? _readValue(root, 'rankSurnamePrefix')
                        : '',
                    surnameSuffix: customSurname
                        ? _readValue(root, 'rankSurnameSuffix')
                        : ''
                };

                var result = RC.createRank(rankData);
                if (!result.success) {
                    _toast(result.reason || 'Failed to create rank.', 'error');
                    return false;
                }

                var persistResult = RC.persist();
                if (!persistResult.success) {
                    _toast('Rank created, but save failed: ' +
                        (persistResult.reason || 'unknown'), 'warning');
                } else {
                    _toast('Rank "' + result.rank.name + '" created.', 'success');
                }

                if (typeof options.onComplete === 'function') {
                    options.onComplete(result.rank);
                }
                window.closeTopModal();
                return true;
            }
        });
    }

    // =========================================================================
    // 5. EDIT RANK MODAL
    // =========================================================================

    function openEditRankModal(rankId, options) {
        options = options || {};
        if (!_hasId(rankId)) {
            _toast('Rank id is required.', 'error');
            return null;
        }

        var rank = RQ.getRank(rankId);
        if (!rank) {
            _toast('Rank not found.', 'error');
            return null;
        }

        var content =
            '<div class="form-group" style="margin-bottom:12px;">' +
                '<label class="form-label">Rank name</label>' +
                '<input type="text" id="rankEditName" value="' + _esc(rank.name) + '" ' +
                'class="form-input" style="width:100%;">' +
            '</div>' +

            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px;">' +
                '<div>' +
                    '<label class="form-label">Level</label>' +
                    '<select id="rankEditPriority" class="form-input" style="width:100%;">' +
                        _buildPriorityOptions(rank.priority) +
                    '</select>' +
                '</div>' +
                '<div>' +
                    '<label class="form-label">Symbol</label>' +
                    '<select id="rankEditSymbol" class="form-input" style="width:100%;">' +
                        _buildSymbolOptions(rank.symbol) +
                    '</select>' +
                '</div>' +
            '</div>' +

            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px;">' +
                '<div>' +
                    '<label class="form-label">Gender restriction</label>' +
                    '<select id="rankEditGender" class="form-input" style="width:100%;">' +
                        _buildGenderOptions(rank.genderRestriction) +
                    '</select>' +
                '</div>' +
                '<div>' +
                    '<label class="form-label">Parent rank</label>' +
                    '<select id="rankEditParent" class="form-input" style="width:100%;">' +
                        _buildRankOptions(rank.parentRankId, {
                            excludeIds: (function () {
                                var ex = {};
                                ex[rankId] = true;
                                return ex;
                            })()
                        }) +
                    '</select>' +
                '</div>' +
            '</div>' +

            '<div class="form-checkbox-row" style="margin-bottom:8px;">' +
                '<label class="form-checkbox">' +
                    '<input type="checkbox" id="rankEditNumbered"' +
                    (rank.numbered === true ? ' checked' : '') + '>' +
                    '<span>Numbered</span>' +
                '</label>' +
            '</div>' +

            '<div id="rankEditNumberingFields" style="display:' +
                (rank.numbered === true ? 'block' : 'none') +
                ';padding:10px;background:var(--bg3);border-radius:6px;margin-bottom:12px;">' +
                '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">' +
                    '<div>' +
                        '<label class="form-label">Numbering style</label>' +
                        '<select id="rankEditNumberingType" class="form-input" style="width:100%;">' +
                            _buildNumberingTypeOptions(rank.numberingType) +
                        '</select>' +
                    '</div>' +
                    '<div>' +
                        '<label class="form-label">Numbering group</label>' +
                        '<select id="rankEditNumberingGroup" class="form-input" style="width:100%;">' +
                            _buildNumberingGroupOptions(rank.numberingGroup) +
                        '</select>' +
                    '</div>' +
                '</div>' +
                '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">' +
                    '<div>' +
                        '<label class="form-label">Prefix</label>' +
                        '<input type="text" id="rankEditNumberingPrefix" value="' +
                        _esc(rank.numberingPrefix || '') + '" ' +
                        'class="form-input" style="width:100%;">' +
                    '</div>' +
                    '<div>' +
                        '<label class="form-label">Suffix</label>' +
                        '<input type="text" id="rankEditNumberingSuffix" value="' +
                        _esc(rank.numberingSuffix || '') + '" ' +
                        'class="form-input" style="width:100%;">' +
                    '</div>' +
                '</div>' +
            '</div>' +

            '<div class="form-checkbox-row" style="margin-bottom:8px;">' +
                '<label class="form-checkbox">' +
                    '<input type="checkbox" id="rankEditDeprecateOnDeath"' +
                    (rank.deprecateOnDeath === true ? ' checked' : '') + '>' +
                    '<span>Deprecate on death</span>' +
                '</label>' +
            '</div>' +

            '<div class="form-checkbox-row" style="margin-bottom:8px;">' +
                '<label class="form-checkbox">' +
                    '<input type="checkbox" id="rankEditAllowsMultipleSpouses"' +
                    (rank.allowsMultipleSpouses === true ? ' checked' : '') + '>' +
                    '<span>Allows multiple spouses</span>' +
                '</label>' +
            '</div>' +

            '<div class="form-group" style="margin-bottom:8px;">' +
                '<label class="form-label">This rank is inherited by…</label>' +
                '<select id="rankEditInheritanceSource" class="form-input" style="width:100%;">' +
                    _buildInheritanceSourceOptions(rank.inheritanceSource) +
                '</select>' +
                '<small id="rankEditInheritanceHint" class="form-hint" ' +
                    'style="display:block;margin-top:4px;font-size:0.55rem;color:var(--dim);">' +
                    _esc(_inheritanceHintText(rank.inheritanceSource)) +
                '</small>' +
            '</div>' +

            '<div id="rankEditSourceRankField" style="display:' +
                (rank.inheritanceSource && rank.inheritanceSource !== 'none'
                    ? 'block'
                    : 'none') +
                ';margin-bottom:12px;">' +
                '<label class="form-label">…the holder of this rank</label>' +
                '<select id="rankEditSourceRankId" class="form-input" style="width:100%;">' +
                    _buildRankOptions(rank.sourceRankId, {
                        excludeIds: (function () {
                            var ex = {};
                            ex[rankId] = true;
                            return ex;
                        })()
                    }) +
                '</select>' +
                '<small class="form-hint" ' +
                    'style="display:block;margin-top:4px;font-size:0.55rem;color:var(--dim);">' +
                    'The rank that triggers this inheritance. ' +
                    'Choosing "King" means: when someone becomes King, ' +
                    'the eligible relative receives this rank.' +
                '</small>' +
            '</div>' +

            '<div class="form-checkbox-row" style="margin-bottom:8px;">' +
                '<label class="form-checkbox">' +
                    '<input type="checkbox" id="rankEditCustomSurname"' +
                    (rank.customSurnameRule === true ? ' checked' : '') + '>' +
                    '<span>Custom surname rule</span>' +
                '</label>' +
            '</div>' +

            '<div id="rankEditSurnameFields" style="display:' +
                (rank.customSurnameRule === true ? 'block' : 'none') +
                ';padding:10px;background:var(--bg3);border-radius:6px;margin-bottom:12px;">' +
                '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">' +
                    '<div>' +
                        '<label class="form-label">Connector</label>' +
                        '<input type="text" id="rankEditSurnameConnector" value="' +
                        _esc(rank.surnameConnector || 'of') + '" ' +
                        'class="form-input" style="width:100%;">' +
                    '</div>' +
                    '<div>' +
                        '<label class="form-label">Prefix</label>' +
                        '<input type="text" id="rankEditSurnamePrefix" value="' +
                        _esc(rank.surnamePrefix || '') + '" ' +
                        'class="form-input" style="width:100%;">' +
                    '</div>' +
                    '<div>' +
                        '<label class="form-label">Suffix</label>' +
                        '<input type="text" id="rankEditSurnameSuffix" value="' +
                        _esc(rank.surnameSuffix || '') + '" ' +
                        'class="form-input" style="width:100%;">' +
                    '</div>' +
                '</div>' +
            '</div>';

        return window.openModal({
            titleHtml: _esc(options.title || ('Edit rank: ' + rank.name)),
            contentHtml: content,
            confirmText: 'Save',
            cancelText: 'Cancel',
            onOpen: function (root) {
                var numbered = root.querySelector('#rankEditNumbered');
                var numberingFields = root.querySelector('#rankEditNumberingFields');
                if (numbered && numberingFields) {
                    numbered.addEventListener('change', function () {
                        numberingFields.style.display = this.checked ? 'block' : 'none';
                    });
                }

                var surname = root.querySelector('#rankEditCustomSurname');
                var surnameFields = root.querySelector('#rankEditSurnameFields');
                if (surname && surnameFields) {
                    surname.addEventListener('change', function () {
                        surnameFields.style.display = this.checked ? 'block' : 'none';
                    });
                }

                var inher = root.querySelector('#rankEditInheritanceSource');
                var sourceRankField = root.querySelector('#rankEditSourceRankField');
                var inherHint = root.querySelector('#rankEditInheritanceHint');
                if (inher && sourceRankField) {
                    inher.addEventListener('change', function () {
                        var v = this.value;
                        sourceRankField.style.display =
                            v === 'none' ? 'none' : 'block';
                        if (inherHint) {
                            inherHint.textContent = _inheritanceHintText(v);
                        }
                    });
                }
            },
            onConfirm: function (root) {
                var numbered = _readChecked(root, 'rankEditNumbered');
                var inheritanceSource = _readValue(root, 'rankEditInheritanceSource') || 'none';
                var sourceRankId = inheritanceSource === 'none'
                    ? null
                    : (_readValue(root, 'rankEditSourceRankId') || null);
                var customSurname = _readChecked(root, 'rankEditCustomSurname');

                var updates = {
                    name: _readValue(root, 'rankEditName'),
                    priority: _readNumber(root, 'rankEditPriority', rank.priority),
                    symbol: _readValue(root, 'rankEditSymbol') || DEFAULT_SYMBOL,
                    genderRestriction: _readValue(root, 'rankEditGender') || 'either',
                    parentRankId: _readValue(root, 'rankEditParent') || null,
                    numbered: numbered,
                    numberingType: numbered
                        ? (_readValue(root, 'rankEditNumberingType') || 'reign')
                        : 'reign',
                    numberingGroup: numbered
                        ? (_readValue(root, 'rankEditNumberingGroup') || 'global')
                        : 'global',
                    numberingPrefix: numbered
                        ? _readValue(root, 'rankEditNumberingPrefix')
                        : '',
                    numberingSuffix: numbered
                        ? _readValue(root, 'rankEditNumberingSuffix')
                        : '',
                    deprecateOnDeath: _readChecked(root, 'rankEditDeprecateOnDeath'),
                    allowsMultipleSpouses: _readChecked(root, 'rankEditAllowsMultipleSpouses'),
                    inheritanceSource: inheritanceSource,
                    sourceRankId: sourceRankId,
                    customSurnameRule: customSurname,
                    surnameConnector: customSurname
                        ? _readValue(root, 'rankEditSurnameConnector')
                        : 'of',
                    surnamePrefix: customSurname
                        ? _readValue(root, 'rankEditSurnamePrefix')
                        : '',
                    surnameSuffix: customSurname
                        ? _readValue(root, 'rankEditSurnameSuffix')
                        : ''
                };

                var result = RC.updateRank(rankId, updates);
                if (!result.success) {
                    _toast(result.reason || 'Failed to update rank.', 'error');
                    return false;
                }

                var persistResult = RC.persist();
                if (!persistResult.success) {
                    _toast('Rank updated, but save failed: ' +
                        (persistResult.reason || 'unknown'), 'warning');
                } else {
                    _toast('Rank "' + result.rank.name + '" updated.', 'success');
                }

                if (typeof options.onComplete === 'function') {
                    options.onComplete(result.rank);
                }
                window.closeTopModal();
                return true;
            }
        });
    }

    // =========================================================================
    // 6. ASSIGN RANK MODAL
    // =========================================================================

    function openAssignRankModal(options) {
        options = options || {};
        var mode = options.mode === 'bulk' ? 'bulk' : 'single';
        var preselectedRankId = options.rankId || null;
        var preselectedCharacterId = options.characterId || null;
        var ranks = RQ.getAllRanks();

        if (ranks.length === 0) {
            _toast('No ranks available. Create a rank first.', 'warning');
            return null;
        }
        if (typeof window.openCharacterSelector !== 'function') {
            _toast('Character selector is not available. Load modals-char-selector.js first.', 'error');
            return null;
        }

        var selectedRankId = preselectedRankId || ranks[0].id;
        var selectedCharacterIds = preselectedCharacterId ? [preselectedCharacterId] : [];
        var modalRootRef = null;

        function _q(id) {
            return modalRootRef ? modalRootRef.querySelector('#' + id) : null;
        }

        function currentRank() {
            return RQ.getRank(selectedRankId);
        }

        // Keep rank-specific eligibility here, but delegate all actual
        // character browsing, filtering and selection UI to the shared picker.
        function eligibleIds() {
            var rank = currentRank();
            if (!rank) return [];
            var all = CS.getAllCharacters();
            var out = [];
            for (var i = 0; i < all.length; i++) {
                var c = all[i];
                if (!c || !c.id || c.isDeceased === true || c.isDeleted === true) continue;
                if (rank.genderRestriction !== 'either' && c.gender !== rank.genderRestriction) continue;
                var has = false;
                if (Array.isArray(c.rankAssignments)) {
                    for (var j = 0; j < c.rankAssignments.length; j++) {
                        var assignment = c.rankAssignments[j];
                        if (assignment && assignment.rankId === rank.id
                            && assignment.isDeprecated !== true) {
                            has = true;
                            break;
                        }
                    }
                }
                if (!has) out.push(c.id);
            }
            return out;
        }

        function renderSelected() {
            var host = _q('assignRankSelected');
            if (!host) return;
            if (!selectedCharacterIds.length) {
                host.innerHTML = '<div class="form-hint">No characters selected.</div>';
                return;
            }
            var html = '';
            for (var i = 0; i < selectedCharacterIds.length; i++) {
                var c = CS.getCharacter(selectedCharacterIds[i]);
                if (!c) continue;
                html += '<div class="assign-rank-selected-row" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;margin:3px 0;background:var(--bg2);border:1px solid var(--border);border-radius:5px;">' +
                    '<span>' + _esc(_displayName(c)) + '</span>' +
                    '<button type="button" class="btn small" data-remove-character="' + _esc(c.id) + '" aria-label="Remove ' + _esc(_displayName(c)) + '">Remove</button>' +
                    '</div>';
            }
            host.innerHTML = html || '<div class="form-hint">No characters selected.</div>';
            var buttons = host.querySelectorAll('[data-remove-character]');
            for (var j = 0; j < buttons.length; j++) {
                buttons[j].addEventListener('click', function () {
                    var id = this.getAttribute('data-remove-character');
                    selectedCharacterIds = selectedCharacterIds.filter(function (cid) { return cid !== id; });
                    renderSelected();
                });
            }
        }

        function openPicker() {
            var allowed = eligibleIds();
            if (mode === 'bulk') {
                allowed = allowed.filter(function (id) {
                    return selectedCharacterIds.indexOf(id) === -1;
                });
            }
            if (!allowed.length) {
                _toast(mode === 'bulk'
                    ? 'There are no additional eligible characters to add.'
                    : 'There are no eligible characters for this rank.', 'warning');
                return;
            }
            window.openCharacterSelector({
                title: mode === 'bulk' ? 'Add characters to rank assignment' : 'Select character for rank assignment',
                allowedIds: allowed,
                filters: { showDeceased: false },
                onSelect: function (character) {
                    if (!character || !character.id) return;
                    if (mode === 'single') selectedCharacterIds = [character.id];
                    else if (selectedCharacterIds.indexOf(character.id) === -1) selectedCharacterIds.push(character.id);
                    renderSelected();
                }
            });
        }

        var assignModalContent =
            '<div class="form-group" style="margin-bottom:10px;">' +
                '<label class="form-label">Rank</label>' +
                '<select id="assignRankSelect" class="form-input" style="width:100%;">' +
                    _buildRankOptions(selectedRankId, { includeEmpty: false }) +
                '</select>' +
            '</div>' +
            '<div id="assignRankInfo" style="padding:8px 10px;background:var(--bg2);border-radius:6px;margin-bottom:12px;font-size:0.65rem;color:var(--dim);"></div>' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">' +
                '<label class="form-label" style="margin:0;">' + (mode === 'bulk' ? 'Characters' : 'Character') + '</label>' +
                '<button type="button" id="assignRankChoose" class="btn small">' + (mode === 'bulk' ? 'Add character' : 'Choose character') + '</button>' +
            '</div>' +
            '<div id="assignRankSelected" style="max-height:220px;overflow-y:auto;border:1px solid var(--border);border-radius:6px;padding:6px;"></div>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px;">' +
                '<div><label class="form-label">Skill level</label><input type="number" id="assignRankSkill" value="10" min="0" max="100" class="form-input" style="width:100%;"></div>' +
                '<div><label class="form-label">Assigned year</label><input type="number" id="assignRankYear" value="' + _esc(_currentYear()) + '" class="form-input" style="width:100%;"></div>' +
            '</div>' +
            '<div class="form-group" style="margin-top:10px;">' +
                '<label class="form-label">Notes</label><input type="text" id="assignRankNotes" class="form-input" placeholder="Optional notes..." style="width:100%;">' +
            '</div>';

        return window.openModal({
            titleHtml: _esc(options.title || (mode === 'bulk' ? 'Assign Rank (Bulk)' : 'Assign Rank')),
            contentHtml: assignModalContent,
            confirmText: mode === 'bulk' ? 'Assign to Selected' : 'Assign',
            cancelText: 'Cancel',
            onOpen: function (root) {
                modalRootRef = root;
                function refreshInfo() {
                    var info = _q('assignRankInfo');
                    var rank = currentRank();
                    if (!info || !rank) return;
                    var parts = [_esc(rank.name)];
                    if (rank.genderRestriction !== 'either') parts.push('restricted: ' + _esc(rank.genderRestriction));
                    if (rank.numbered === true) parts.push('numbered');
                    if (rank.deprecateOnDeath === true) parts.push('deprecates on death');
                    info.innerHTML = parts.join(' · ');
                }
                var rankSelect = _q('assignRankSelect');
                if (rankSelect) rankSelect.addEventListener('change', function () {
                    selectedRankId = this.value;
                    var allowed = eligibleIds();
                    selectedCharacterIds = selectedCharacterIds.filter(function (id) {
                        return allowed.indexOf(id) !== -1;
                    });
                    refreshInfo();
                    renderSelected();
                });
                var choose = _q('assignRankChoose');
                if (choose) choose.addEventListener('click', openPicker);
                refreshInfo();
                renderSelected();
            },
            onConfirm: function (root) {
                if (!_hasId(selectedRankId)) {
                    _toast('Please select a rank.', 'error');
                    return false;
                }
                if (selectedCharacterIds.length === 0) {
                    _toast('Select at least one character.', 'error');
                    return false;
                }
                var assignOptions = {
                    notes: _readValue(root, 'assignRankNotes'),
                    assignedYear: _readNumber(root, 'assignRankYear', _currentYear()),
                    skillLevel: _readNumber(root, 'assignRankSkill', 10)
                };
                var result;
                if (mode === 'bulk') {
                    result = RC.bulkAssignRank(selectedCharacterIds, selectedRankId, assignOptions);
                } else {
                    result = RC.assignRankToCharacter(selectedCharacterIds[0], selectedRankId, assignOptions);
                }
                if (!result.success) {
                    _toast(result.reason || 'Rank assignment failed.', 'error');
                    return false;
                }
                var persistResult = RC.persist();
                if (!persistResult.success) {
                    _toast('Assigned, but save failed: ' + (persistResult.reason || 'unknown'), 'warning');
                } else if (mode === 'bulk') {
                    var okCount = result.successful !== undefined ? result.successful
                        : (result.results ? result.results.length : 0);
                    var failCount = result.failed !== undefined ? result.failed
                        : (result.errors ? result.errors.length : 0);
                    _toast('Assigned to ' + okCount + ' character(s)' +
                        (failCount > 0 ? '; ' + failCount + ' failed' : '') + '.',
                        failCount > 0 ? 'warning' : 'success');
                } else {
                    var c = CS.getCharacter(selectedCharacterIds[0]);
                    _toast('Assigned ' + (currentRank() || {}).name + ' to ' + _displayName(c) + '.', 'success');
                }
                if (typeof options.onComplete === 'function') options.onComplete(result);
                window.closeTopModal();
                return true;
            }
        });
    }

    // =========================================================================
    // 7. RANK DETAILS MODAL
    // =========================================================================

    function openRankDetailsModal(rankId, options) {
        options = options || {};
        if (!_hasId(rankId)) {
            _toast('Rank id is required.', 'error');
            return null;
        }

        var rank = RQ.getRank(rankId);
        if (!rank) {
            _toast('Rank not found.', 'error');
            return null;
        }

        var stats = RQ.getRankHolderStats(rankId);
        var levelName = RQ.getRankLevelName(rank.priority);
        var levelIcon = RQ.getRankLevelIcon(rank.priority);
        var rules = RQ.getInheritanceRulesForRank(rankId);

        var parentRank = null;
        if (_hasId(rank.parentRankId)) {
            parentRank = RQ.getRank(rank.parentRankId);
        }
        var sourceRank = null;
        if (_hasId(rank.sourceRankId)) {
            sourceRank = RQ.getRank(rank.sourceRankId);
        }

        /**
         * Single sentence describing this rank's inheritance rule, in the
         * direction the user thinks: "this rank is inherited by X of the
         * holder of Y". Matches the field labels and hints in the create
         * and edit modals.
         */
        function _inheritanceSentence() {
            if (rank.inheritanceSource === 'parent' && sourceRank) {
                return 'Inherited by the children of the holder of "' +
                    sourceRank.name + '"';
            }
            if (rank.inheritanceSource === 'spouse' && sourceRank) {
                return 'Inherited by the spouse of the holder of "' +
                    sourceRank.name + '"';
            }
            return 'None — held directly, does not pass to anyone';
        }

        function statBlock(label, value) {
            return '<div style="padding:8px;background:var(--bg3);border-radius:6px;">' +
                '<div style="font-size:0.5rem;color:var(--dim);text-transform:uppercase;">' +
                    _esc(label) + '</div>' +
                '<div style="font-size:0.85rem;">' + _esc(value) + '</div>' +
            '</div>';
        }

        function row(label, value) {
            return '<div style="display:grid;grid-template-columns:1fr 1fr;' +
                'gap:8px;padding:4px 0;">' +
                '<div style="color:var(--dim);font-size:0.65rem;">' + _esc(label) + '</div>' +
                '<div style="font-size:0.7rem;">' + _esc(value) + '</div>' +
            '</div>';
        }

        var content =
            '<div style="display:grid;grid-template-columns:auto 1fr;gap:12px;' +
            'align-items:center;margin-bottom:14px;">' +
                '<div style="font-size:2rem;line-height:1;">' +
                    _esc(rank.symbol || DEFAULT_SYMBOL) +
                '</div>' +
                '<div>' +
                    '<div style="font-size:1rem;font-weight:600;">' +
                        _esc(rank.name) + '</div>' +
                    '<div style="font-size:0.65rem;color:var(--dim);' +
                    'display:flex;align-items:center;gap:6px;">' +
                        levelIcon + ' ' + _esc(levelName) +
                    '</div>' +
                '</div>' +
            '</div>' +

            '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;' +
            'margin-bottom:14px;">' +
                statBlock('Holders', stats.total) +
                statBlock('Living', stats.living) +
                statBlock('Deceased', stats.deceased) +
            '</div>' +

            '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;' +
            'margin-bottom:14px;">' +
                statBlock('Minors', stats.minors) +
                statBlock('Adults', stats.adults) +
                statBlock('Elders', stats.elders) +
            '</div>' +

            '<div style="padding:10px;background:var(--bg2);border-radius:6px;' +
            'margin-bottom:12px;">' +
                row('Gender restriction', rank.genderRestriction || 'either') +
                row('Numbered', rank.numbered === true
                    ? ('Yes (' + (rank.numberingType || 'reign') +
                        ', group: ' + (rank.numberingGroup || 'global') + ')')
                    : 'No') +
                row('Deprecates on death',
                    rank.deprecateOnDeath === true ? 'Yes' : 'No') +
                row('Allows multiple spouses',
                    rank.allowsMultipleSpouses === true ? 'Yes' : 'No') +
                row('Inheritance', _inheritanceSentence()) +
                (parentRank
                    ? row('Parent rank', parentRank.name)
                    : '') +
                row('Custom surname rule',
                    rank.customSurnameRule === true ? 'Yes' : 'No') +
                (rank.customSurnameRule === true
                    ? row('Surname pattern',
                        (rank.surnameConnector || 'of') + ' ' +
                        (rank.surnamePrefix || '') + 'Location' +
                        (rank.surnameSuffix || ''))
                    : '') +
            '</div>' +

            (rules.length > 0
                ? '<div style="margin-bottom:12px;">' +
                    '<div class="form-label">Inheritance rules</div>' +
                    rules.map(function (rule, idx) {
                        var childName = rule.childRankId
                            ? (RQ.getRank(rule.childRankId) || {}).name
                            : '—';
                        var femaleName = rule.childRankIdFemale
                            ? (RQ.getRank(rule.childRankIdFemale) || {}).name
                            : null;
                        var line = childName;
                        if (femaleName && femaleName !== childName) {
                            line += ' (male) / ' + femaleName + ' (female)';
                        }
                        var extra = [];
                        if (rule.minChildAge) extra.push('min age ' + rule.minChildAge);
                        if (rule.maxChildren !== null && rule.maxChildren !== undefined) {
                            extra.push('max ' + rule.maxChildren + ' children');
                        }
                        return '<div style="padding:6px 10px;background:var(--bg2);' +
                            'border-radius:4px;margin-bottom:4px;font-size:0.65rem;">' +
                            '<span style="color:var(--dim);">' + (idx + 1) + '. </span>' +
                            _esc(line) +
                            (extra.length > 0
                                ? ' <span style="color:var(--dim);">— ' +
                                    _esc(extra.join(', ')) + '</span>'
                                : '') +
                            '</div>';
                    }).join('') +
                  '</div>'
                : '') +

            '<div style="padding:8px;background:var(--bg3);border-radius:6px;' +
            'font-size:0.55rem;color:var(--dim);">' +
                'Rank ID: ' + _esc(rank.id) +
            '</div>';

        return window.openModal({
            titleHtml: _esc(options.title || 'Rank details'),
            contentHtml: content,
            confirmText: 'Close',
            cancelText: '',
            onConfirm: function () {
                return true;
            }
        });
    }

    // =========================================================================
    // 8. EXPORTS
    // =========================================================================

    window.RankModals = {
        openCreateRankModal: openCreateRankModal,
        openEditRankModal: openEditRankModal,
        openAssignRankModal: openAssignRankModal,
        openRankDetailsModal: openRankDetailsModal
    };

    // Legacy alias.
    window._rankModals = window.RankModals;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.RankModals;
    }
})();
