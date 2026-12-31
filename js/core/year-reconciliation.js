/**
 * =============================================================================
 * STILL WATERS - SELECTED YEAR RECONCILIATION
 * =============================================================================
 *
 * Year selection is the entry point for resolving and reconciling the selected
 * historical year. Domain stages register explicit, repeatable handlers here.
 *
 * A handler must reconcile its own year-specific outcomes. It must not assume
 * that a year is processed only once, and must not mutate outcomes belonging
 * to other years. Handlers own their persistence and correction semantics.
 *
 * This coordinator deliberately does not call the legacy annual processor:
 * that pipeline contains irreversible and non-repeatable stages and cannot be
 * safely attached to year navigation until those stages have migrated.
 * =============================================================================
 */
(function () {
    'use strict';

    var stages = Object.create(null);
    var reconciling = false;

    function validYear(year) {
        return typeof window.isValidYear === 'function'
            ? window.isValidYear(year)
            : Number.isInteger(year) && year >= -10000 && year <= 9999;
    }

    function registerStage(key, handler, options) {
        options = options || {};
        if (typeof key !== 'string' || !key.trim()) {
            return { success: false, reason: 'A non-empty stage key is required.' };
        }
        if (typeof handler !== 'function') {
            return { success: false, reason: 'A reconciliation handler must be a function.' };
        }
        if (stages[key]) {
            return { success: false, reason: 'A reconciliation stage is already registered: ' + key };
        }

        stages[key] = {
            key: key,
            handler: handler,
            priority: Number.isFinite(options.priority) ? options.priority : 100
        };
        return { success: true, key: key };
    }

    function unregisterStage(key) {
        if (!stages[key]) return false;
        delete stages[key];
        return true;
    }

    function getRegisteredStages() {
        return Object.keys(stages).map(function (key) {
            return { key: key, priority: stages[key].priority };
        }).sort(function (a, b) {
            return a.priority - b.priority || a.key.localeCompare(b.key);
        });
    }

    function reconcile(year, options) {
        options = options || {};
        if (!validYear(year)) {
            return {
                success: false,
                year: year,
                reason: 'Invalid selected year.',
                stages: [],
                errors: [{ stage: 'coordinator', error: 'Invalid selected year.' }]
            };
        }
        if (reconciling) {
            return {
                success: false,
                year: year,
                reason: 'Year reconciliation is already running.',
                stages: [],
                errors: [{ stage: 'coordinator', error: 'Re-entrant reconciliation is not allowed.' }]
            };
        }

        reconciling = true;
        // Freeze handler references for this run. Registry changes made by a
        // stage apply to the next reconciliation, not the current sequence.
        var ordered = getRegisteredStages().map(function (stage) {
            return {
                key: stage.key,
                priority: stage.priority,
                handler: stages[stage.key].handler
            };
        });
        var results = [];
        var errors = [];
        if (ordered.length === 0) {
            errors.push({
                stage: 'coordinator',
                error: 'No selected-year reconciliation stages are registered. The year context changed, but no domain outcomes were reconciled.'
            });
        }
        var context = {
            year: year,
            reason: options.reason || 'explicit-reconciliation',
            previousYear: options.previousYear,
            changed: options.previousYear !== undefined && options.previousYear !== year,
            dryRun: options.dryRun === true
        };

        try {
            ordered.forEach(function (stage) {
                try {
                    var result = stage.handler(year, context);
                    if (result && result.success === false) {
                        errors.push({
                            stage: stage.key,
                            error: result.reason || result.error || 'Stage reported failure.',
                            result: result
                        });
                    }
                    results.push({
                        key: stage.key,
                        success: !(result && result.success === false),
                        result: result === undefined ? null : result
                    });
                } catch (error) {
                    errors.push({
                        stage: stage.key,
                        error: error && error.message ? error.message : String(error)
                    });
                    results.push({
                        key: stage.key,
                        success: false,
                        error: error && error.message ? error.message : String(error)
                    });
                }
            });
        } finally {
            reconciling = false;
        }

        return {
            success: errors.length === 0 && ordered.length > 0,
            year: year,
            reason: context.reason,
            noStagesRegistered: ordered.length === 0,
            stages: results,
            errors: errors
        };
    }

    window.YearReconciliation = {
        registerStage: registerStage,
        unregisterStage: unregisterStage,
        getRegisteredStages: getRegisteredStages,
        reconcile: reconcile
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.YearReconciliation;
    }
})();
