/**
 * =============================================================================
 * STILL WATERS - INDUSTRY PROCESSOR (industry-processor.js)
 * =============================================================================
 *
 * LOCATION: js/industry/industry-processor.js
 *
 * Annual processing orchestration.
 *
 * This file:
 *   - decides which enterprises are eligible for processing
 *   - delegates economic calculation to IndustryEconomics
 *   - delegates commit to IndustryCommands.applyAnnualProcessing
 *   - persists once per batch, per the batch caller's instruction
 *   - exposes a location-scoped batch entry point for settlement tabs
 *
 * This file does NOT:
 *   - compute economic transitions (IndustryEconomics does)
 *   - mutate enterprise records (IndustryCommands does)
 *   - write to storage except through IndustryCommands.persist
 *   - toast, render, or touch the DOM
 *   - fabricate defaults for missing economic values
 *
 * PERSISTENCE MODEL:
 *   The processor does not save. It delegates to IndustryCommands which
 *   also does not save. The caller decides when to persist.
 *
 *   Three entry points, three scopes:
 *
 *     processAnnualEnterprise(id)
 *       Single-enterprise entry. Persists once at the end. This is the
 *       shape a details-modal "Process Year" button wants.
 *
 *     processAnnualEnterprise(id, { persist: false })
 *       Same computation, no persist. Used by the batch entries to
 *       coalesce one save across the batch.
 *
 *     processAllEnterprises()
 *       World-wide batch entry. Calls processAnnualEnterprise(id,
 *       { persist: false }) for each eligible enterprise in the whole
 *       catalogue, then persists once at the end.
 *
 *     processEnterprisesForLocation(locationId)
 *       Location-scoped batch entry. Same semantics as
 *       processAllEnterprises but restricted to enterprises whose
 *       locationId matches the argument. Persists once at the end.
 *
 *   If you want to suppress persistence entirely, call
 *   processAnnualEnterprise(id, { persist: false }) directly and persist
 *   yourself when you're ready. Both batch entries honour the
 *   { persist: false } option.
 *
 * CONTRACT:
 *   Every entry point returns a structured result. It never throws for a
 *   domain error. Programming errors (missing dependency, invalid argument
 *   type where the caller is expected to have validated) throw at load or
 *   at call, matching the rest of the domain.
 *
 * LOCATION-SCOPED SCOPE:
 *   processEnterprisesForLocation(locationId) selects enterprises whose
 *   locationId === locationId. It does NOT walk the location subtree.
 *   A settlement tab that wants subtree-wide processing must resolve the
 *   subtree itself and call processAnnualEnterprise per enterprise, or a
 *   future revision must add processEnterprisesForLocationSubtree.
 *   This matches the scope the settlement industry tab documented: "the
 *   tab processes only the enterprises at context.locationId."
 *
 *   The eligibility gate is the same one processAllEnterprises uses
 *   (_isEligibleForProcessing). Ineligible enterprises at the location
 *   are SKIPPED (not counted as failures). This is why the settlement tab
 *   no longer needs to pre-filter by status before calling this method —
 *   the processor's own gate handles it, and the tab's previous
 *   pre-filter (which produced spurious failures because the single-
 *   enterprise entry returns { success: false } for ineligible records)
 *   is now redundant.
 *
 * DEPENDENCIES (REQUIRED at load):
 *   - industry-queries.js   (IndustryQueries)
 *   - industry-commands.js  (IndustryCommands)
 *   - industry-economics.js (IndustryEconomics)
 *   - time.js               (getCurrentYear)
 *
 * DEPENDENCIES (REQUIRED at batch call time):
 *   - industry-state.js     (transaction snapshots / restoration)
 *   - household-state.js    (Household snapshots when needed)
 *
 * ICON POLICY: No emojis. No icons.
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision:
 *     - Added processEnterprisesForLocation(locationId, options). The
 *       settlement industry tab's "Process All" button previously
 *       composed this loop itself (query summaries, filter to active,
 *       call processAnnualEnterprise per enterprise with persist:false,
 *       persist once at the end). The composition drifted: the tab's
 *       pre-filter produced spurious failures for ineligible
 *       enterprises because processAnnualEnterprise returns
 *       { success: false } for them, not { success: true, skipped }.
 *       Moving the loop into the processor puts the eligibility gate
 *       and the batch composition in one place, so the tab can drop
 *       its pre-filter and delegate cleanly.
 *     - processAllEnterprises now shares its loop body with the new
 *       location-scoped entry via a private _processBatch(enterprises,
 *       options) helper. Behaviour is identical to the prior
 *       processAllEnterprises.
 *     - No other behavioural change. processAnnualEnterprise is
 *       byte-identical. The persistence model is unchanged: each batch
 *       entry persists once at the end, only if something was actually
 *       mutated.
 * =============================================================================
 */

(function () {
    'use strict';

    // =========================================================================
    // 1. LOAD-TIME DEPENDENCY VERIFICATION
    // =========================================================================

    if (typeof window.IndustryQueries === 'undefined') {
        throw new Error(
            'industry-processor.js requires industry-queries.js to load first.'
        );
    }
    if (typeof window.IndustryCommands === 'undefined') {
        throw new Error(
            'industry-processor.js requires industry-commands.js to load first.'
        );
    }
    if (typeof window.IndustryEconomics === 'undefined') {
        throw new Error(
            'industry-processor.js requires industry-economics.js to load first.'
        );
    }
    if (typeof window.getCurrentYear !== 'function') {
        throw new Error(
            'industry-processor.js requires time.js (getCurrentYear).'
        );
    }

    var IQ = window.IndustryQueries;
    var IC = window.IndustryCommands;
    var IE = window.IndustryEconomics;

    // =========================================================================
    // 2. ELIGIBILITY
    // =========================================================================

    /**
     * True if the enterprise is eligible for annual processing.
     *
     * Only active enterprises process. Bankrupt, closed, inactive, and
     * demolished enterprises are skipped.
     */
    function _isEligibleForProcessing(enterprise) {
        if (!enterprise) return false;
        if (enterprise.status !== 'active') return false;
        return true;
    }

    // =========================================================================
    // 3. SINGLE ENTERPRISE PROCESSING
    // =========================================================================

    /**
     * Processes one enterprise's annual economics.
     *
     * Flow:
     *   read → calculate → commit → (optionally) persist
     *
     * @param {string} enterpriseId
     * @param {Object} [options]
     * @param {boolean} [options.persist=true] — call IndustryCommands.persist()
     *                                            at the end of a successful run
     * @returns {Object}
     *   { success: true, skipped?: boolean, ... }
     *   { success: false, reason }
     */
    function processAnnualEnterprise(enterpriseId, options) {
        options = options || {};
        var shouldPersist = options.persist !== false;

        if (typeof enterpriseId !== 'string' || enterpriseId.length === 0) {
            return { success: false, reason: 'Enterprise id is required' };
        }

        var enterprise = IQ.getEnterprise(enterpriseId);
        if (!enterprise) {
            return { success: false, reason: 'Enterprise not found' };
        }

        if (!_isEligibleForProcessing(enterprise)) {
            return {
                success: false,
                reason: 'Enterprise is not eligible for processing (status: ' +
                    enterprise.status + ')'
            };
        }

        var currentYear = options.year === undefined || options.year === null
            ? window.getCurrentYear()
            : options.year;
        if (typeof window.isValidYear === 'function' &&
            window.isValidYear(currentYear) !== true) {
            return { success: false, reason: 'Annual processing requires a valid world year.' };
        }

        // Reconcile only deaths effective by the requested processing year.
        // Using the permanent current isDeceased flag without the selected
        // year removes a worker from an earlier historical year's payroll.
        var deceasedSync = IC.syncDeceasedWorkers
            ? IC.syncDeceasedWorkers(enterpriseId, { year: currentYear })
            : { success: true, deceasedWorkerIds: [] };
        if (!deceasedSync || deceasedSync.success !== true) return deceasedSync;
        var deceasedWorkersUpdated = (deceasedSync.deceasedWorkerIds || []).length;
        enterprise = IQ.getEnterprise(enterpriseId);

        var transition = IE.calculateAnnualTransition(enterprise, currentYear);
        if (!transition.ok) {
            return { success: false, reason: transition.reason };
        }

        // Nothing to process. Short-circuit. No command, no persist.
        if (transition.yearsProcessed === 0) {
            if (deceasedWorkersUpdated > 0 && shouldPersist) {
                var deathSyncSave = IC.persist();
                if (!deathSyncSave || deathSyncSave.success !== true) return { success: false, reason: deathSyncSave && deathSyncSave.reason ? deathSyncSave.reason : 'Could not save deceased employee history.' };
            }
            return {
                success: true,
                skipped: true,
                enterpriseId: enterprise.id,
                enterpriseName: enterprise.name,
                year: currentYear,
                yearsProcessed: 0,
                reason: 'Already processed for year ' + currentYear,
                deceasedWorkersUpdated: deceasedWorkersUpdated
            };
        }

        // Dividends are paid from the profit generated in this processing
        // period. The payment is deducted from enterprise wealth so the same
        // profit is never counted both as retained company cash and personal income.
        var shareholders = Array.isArray(enterprise.shareholders) ? enterprise.shareholders : [];
        var shareHistory = Array.isArray(enterprise.shareHistory) ? enterprise.shareHistory : [];
        var dividendPayments = [];
        var dividendTotal = 0;

        // Reconstruct the ownership that applied in each processed year by
        // reversing later share-history events from the current holdings.
        // This prevents a shareholder who bought in a later year from being
        // paid for earlier years that they did not own.
        function holdingsAtYear(targetYear) {
            var holdings = {};
            for (var hi = 0; hi < shareholders.length; hi++) {
                var currentHolder = shareholders[hi];
                holdings[currentHolder.holderType + ':' + currentHolder.holderId] = {
                    holderType: currentHolder.holderType,
                    holderId: currentHolder.holderId,
                    shares: currentHolder.shares
                };
            }
            for (var hri = shareHistory.length - 1; hri >= 0; hri--) {
                var event = shareHistory[hri];
                if (!event || typeof event.year !== 'number' || event.year <= targetYear) continue;
                var key = event.holderType + ':' + event.holderId;
                if (event.action === 'shares_acquired') {
                    delete holdings[key];
                } else if (event.action === 'shares_changed' ||
                    event.action === 'shares_removed' ||
                    event.action === 'shares_transferred_out' ||
                    event.action === 'shares_transferred_in') {
                    if (typeof event.previousShares === 'number' && event.previousShares > 0) {
                        holdings[key] = {
                            holderType: event.holderType,
                            holderId: event.holderId,
                            shares: event.previousShares
                        };
                    } else {
                        delete holdings[key];
                    }
                }
            }
            return Object.keys(holdings).map(function (key) { return holdings[key]; });
        }

        if (transition.totalProfit > 0 && transition.netProfit > 0) {
            var firstProcessedYear = currentYear - transition.yearsProcessed + 1;
            var annualProfitCents = Math.round(transition.netProfit * 100);
            // Default to the historic full-distribution behaviour for older saves.
            // Enterprises can now retain a configured share of annual profit.
            var dividendPayoutRate = typeof enterprise.dividendPayoutRate === 'number' &&
                isFinite(enterprise.dividendPayoutRate)
                ? Math.max(0, Math.min(1, enterprise.dividendPayoutRate)) : 1;
            var annualDividendCents = Math.floor(annualProfitCents * dividendPayoutRate);
            for (var yearOffset = 0; yearOffset < transition.yearsProcessed; yearOffset++) {
                var dividendYear = firstProcessedYear + yearOffset;
                var annualHolders = holdingsAtYear(dividendYear);
                var annualShareTotal = annualHolders.reduce(function (sum, holder) {
                    return sum + (typeof holder.shares === 'number' && isFinite(holder.shares) ? holder.shares : 0);
                }, 0);
                if (annualShareTotal <= 0 || annualDividendCents <= 0) continue;
                var allocatedCents = 0;
                for (var di = 0; di < annualHolders.length; di++) {
                    var holder = annualHolders[di];
                    var cents = di === annualHolders.length - 1
                        ? annualDividendCents - allocatedCents
                        : Math.floor(annualDividendCents * holder.shares / annualShareTotal);
                    allocatedCents += cents;
                    var amount = cents / 100;
                    if (amount <= 0) continue;
                    dividendPayments.push({
                        year: dividendYear,
                        holderType: holder.holderType,
                        holderId: holder.holderId,
                        shares: holder.shares,
                        amount: amount
                    });
                    dividendTotal += amount;
                }
            }
        }

        // When there has never been a shareholder, preserve the existing
        // household-owner profit transfer. Historical shareholders who have
        // since exited do not cause old profits to be paid to the current owner.
        var householdTransfer = null;
        var householdId = null;
        var householdReason = null;
        if (shareholders.length === 0 && shareHistory.length === 0 && enterprise.ownerType === 'household' && enterprise.ownerId) {
            householdTransfer = transition.totalProfit;
            householdId = enterprise.ownerId;
            householdReason = 'Enterprise profit/loss: ' + enterprise.name;
        }

        var distributedWealth = transition.newWealth - dividendTotal;
        var adjustedStatus = transition.nextStatus;
        if (distributedWealth < -100 && adjustedStatus === 'active') adjustedStatus = 'bankrupt';
        var adjustedHistoryEntries = (transition.historyEntries || []).map(function (entry) {
            if (entry && entry.type === 'annual_processing') {
                return Object.assign({}, entry, {
                    newWealth: distributedWealth,
                    dividendsPaid: dividendTotal
                });
            }
            return entry;
        });

        var applyResult = IC.applyAnnualProcessing(enterpriseId, {
            ok: true,
            currentYear: currentYear,
            yearsProcessed: transition.yearsProcessed,
            annualIncome: transition.annualIncome,
            annualExpenses: transition.annualExpenses,
            totalWages: transition.totalWages,
            netProfit: transition.netProfit,
            totalProfit: transition.totalProfit,
            interest: transition.interest,
            newWealth: distributedWealth,
            newDebt: transition.newDebt,
            nextStatus: adjustedStatus,
            historyEntries: adjustedHistoryEntries,
            householdTransfer: householdTransfer,
            householdId: householdId,
            householdReason: householdReason,
            dividendPayments: dividendPayments
        }, {
            persist: shouldPersist,
            notificationQueue: Array.isArray(options.notificationQueue)
                ? options.notificationQueue : null
        });

        if (!applyResult || applyResult.success !== true) {
            return {
                success: false,
                code: applyResult && applyResult.code
                    ? applyResult.code : 'ANNUAL_PROCESSING_FAILED',
                reason: applyResult && applyResult.reason
                    ? applyResult.reason
                    : 'Annual processing command failed',
                transaction: applyResult && applyResult.transaction
                    ? applyResult.transaction : null
            };
        }

        // applyAnnualProcessing owns the coordinated Enterprise +
        // Household transaction and performs the single-entry save when
        // shouldPersist is true. Batch callers suppress it and save once
        // after all individual transactions have been attempted.

        return {
            success: true,
            enterpriseId: enterprise.id,
            enterpriseName: enterprise.name,
            year: currentYear,
            yearsProcessed: transition.yearsProcessed,
            annualIncome: transition.annualIncome,
            annualExpenses: transition.annualExpenses,
            totalWages: transition.totalWages,
            netProfit: transition.netProfit,
            totalProfit: transition.totalProfit,
            dividendsPaid: dividendTotal,
            deceasedWorkersUpdated: deceasedWorkersUpdated,
            dividendPayments: dividendPayments,
            interest: transition.interest,
            newWealth: distributedWealth,
            newDebt: transition.newDebt,
            status: adjustedStatus,
            transactionId: applyResult.transactionId || null,
            notificationErrors: applyResult.notificationErrors || []
        };
    }

    // =========================================================================
    // 4. BATCH PROCESSING — SHARED CORE
    // =========================================================================

    /**
     * Processes a list of enterprises.
     *
     * Each enterprise is processed individually through
     * processAnnualEnterprise with { persist: false }. After every eligible
     * enterprise has been attempted, one IC.persist() is called (unless the
     * caller suppresses it).
     *
     * Failure is per-enterprise and non-fatal: one failed enterprise does
     * not prevent the rest of the batch from running. A failure in the
     * final persist, however, is reported at the batch level.
     *
     * Eligibility is enforced here, not by the caller. Enterprises that are
     * not active are silently skipped and NOT counted as failures. This is
     * why the settlement industry tab no longer pre-filters by status.
     *
     * The returned `attempted` count is the number of enterprises that
     * passed the eligibility gate (i.e. the number of processAnnualEnterprise
     * calls actually made). `skipped` counts only the enterprises that
     * were eligible but reported skipped:true (already processed this year).
     * Ineligible enterprises are neither attempted nor skipped — they are
     * simply not processed, matching processAllEnterprises' historical
     * behaviour.
     *
     * @param {Array} enterprises
     * @param {Object} [options]
     * @param {boolean} [options.persist=true]
     * @returns {Object}
     *   {
     *     success: boolean,
     *     attempted: number,
     *     processed: number,
     *     skipped: number,
     *     failed: number,
     *     results: Object[],
     *     failures: Object[],
     *     persist: { success: boolean, reason?: string } | null
     *   }
     */
    function _processBatch(enterprises, options) {
        options = options || {};
        var shouldPersist = options.persist !== false;

        var list = Array.isArray(enterprises) ? enterprises : [];

        var results = [];
        var failures = [];
        var skipped = 0;
        var attempted = 0;
        var rollbackSnapshots = [];
        var notificationQueue = [];

        for (var i = 0; i < list.length; i++) {
            if (!_isEligibleForProcessing(list[i])) {
                continue;
            }

            attempted++;

            // Capture exact pre-entry records so a failed final batch save
            // can restore every successful Enterprise + Household pair.
            var enterpriseSnapshot = null;
            var householdSnapshot = null;
            var enterpriseState = window.IndustryState;
            var householdId = list[i].ownerType === 'household'
                ? list[i].ownerId : null;
            var householdInternal = window.HouseholdState &&
                window.HouseholdState._internal;

            try {
                if (!enterpriseState ||
                    typeof enterpriseState._transactionSnapshotEnterprise !== 'function') {
                    throw new Error('Industry transaction snapshot support is unavailable.');
                }
                enterpriseSnapshot = enterpriseState._transactionSnapshotEnterprise(list[i].id);
                if (!enterpriseSnapshot) throw new Error('Could not snapshot enterprise: ' + list[i].id);
                if (householdId) {
                    if (!householdInternal ||
                        typeof householdInternal.transactionSnapshotHousehold !== 'function') {
                        throw new Error('Household transaction snapshot support is unavailable.');
                    }
                    householdSnapshot = householdInternal.transactionSnapshotHousehold(householdId);
                    if (!householdSnapshot) throw new Error('Could not snapshot household: ' + householdId);
                }
            } catch (snapshotError) {
                failures.push({
                    enterpriseId: list[i].id,
                    enterpriseName: list[i].name,
                    code: 'TRANSACTION_SNAPSHOT_FAILED',
                    reason: snapshotError && snapshotError.message
                        ? snapshotError.message : 'Could not capture batch rollback snapshot.',
                    transaction: null
                });
                continue;
            }

            var result = processAnnualEnterprise(list[i].id, {
                year: options.year,
                persist: false,
                notificationQueue: notificationQueue
            });

            if (result.success === true) {
                if (result.skipped === true) {
                    skipped++;
                } else {
                    results.push(result);
                    rollbackSnapshots.push({
                        enterprise: enterpriseSnapshot,
                        household: householdSnapshot
                    });
                }
            } else {
                // A persist failure inside a single-enterprise call with
                // persist:false cannot occur (we suppress it), so any
                // failure here is a domain failure — missing enterprise,
                // calculation error, command rejection.
                failures.push({
                    enterpriseId: list[i].id,
                    enterpriseName: list[i].name,
                    code: result.code || 'ANNUAL_PROCESSING_FAILED',
                    reason: result.reason,
                    transaction: result.transaction || null
                });
            }
        }

        // Persist once at the end. Only if something was actually mutated —
        // a batch that produced no state changes has nothing to save.
        var persistResult = null;
        if (shouldPersist && results.length > 0) {
            persistResult = IC.persist();
            if (!persistResult || persistResult.success !== true) {
                var rollbackErrors = [];
                for (var rollbackIndex = rollbackSnapshots.length - 1;
                    rollbackIndex >= 0; rollbackIndex--) {
                    var snapshotPair = rollbackSnapshots[rollbackIndex];
                    try {
                        if (snapshotPair.household) {
                            var restoredHousehold = householdInternal.transactionRestoreHousehold(
                                snapshotPair.household
                            );
                            if (restoredHousehold === false) {
                                throw new Error('Household restoration was rejected.');
                            }
                        }
                    } catch (householdRollbackError) {
                        rollbackErrors.push({
                            domain: 'household',
                            reason: householdRollbackError && householdRollbackError.message
                                ? householdRollbackError.message : 'Household rollback failed.'
                        });
                    }
                    try {
                        var restoredEnterprise = enterpriseState._transactionRestoreEnterprise(
                            snapshotPair.enterprise
                        );
                        if (restoredEnterprise === false ||
                            (restoredEnterprise && restoredEnterprise.success === false)) {
                            throw new Error(restoredEnterprise.reason || 'Enterprise restoration was rejected.');
                        }
                    } catch (enterpriseRollbackError) {
                        rollbackErrors.push({
                            domain: 'industry',
                            reason: enterpriseRollbackError && enterpriseRollbackError.message
                                ? enterpriseRollbackError.message : 'Enterprise rollback failed.'
                        });
                    }
                }

                // Best-effort durable compensation after restoring memory.
                var compensation = IC.persist();
                if (!compensation || compensation.success !== true) {
                    rollbackErrors.push({
                        domain: 'persistence',
                        reason: compensation && compensation.reason
                            ? compensation.reason : 'Could not persist restored batch state.'
                    });
                }

                return {
                    success: false,
                    code: rollbackErrors.length ? 'ROLLBACK_FAILED' : 'BATCH_PERSIST_FAILED',
                    rolledBack: rollbackErrors.length === 0,
                    attempted: attempted,
                    processed: 0,
                    rolledBack: results.length,
                    skipped: skipped,
                    failed: failures.length,
                    results: [],
                    failures: failures,
                    rollbackErrors: rollbackErrors,
                    persist: {
                        success: false,
                        reason: persistResult && persistResult.reason
                            ? persistResult.reason
                            : 'persist failed',
                        compensation: compensation
                    }
                };
            }
        }

        // Notifications are deliberately withheld until the shared batch save
        // succeeds. A subscriber must never observe state that is then rolled back.
        var notificationErrors = [];
        for (var notificationIndex = 0;
            notificationIndex < notificationQueue.length; notificationIndex++) {
            try {
                notificationQueue[notificationIndex]();
            } catch (notificationError) {
                notificationErrors.push({
                    reason: notificationError && notificationError.message
                        ? notificationError.message : 'Post-commit notification failed.'
                });
            }
        }

        return {
            success: failures.length === 0,
            attempted: attempted,
            processed: results.length,
            skipped: skipped,
            failed: failures.length,
            results: results,
            failures: failures,
            persist: persistResult,
            notificationErrors: notificationErrors
        };
    }

    // =========================================================================
    // 5. BATCH PROCESSING — WORLD-WIDE
    // =========================================================================

    /**
     * Processes all eligible enterprises in the whole catalogue.
     *
     * See _processBatch for the semantics. processAllEnterprises is the
     * historical entry point; its result shape and behaviour are
     * unchanged from the prior revision.
     *
     * @param {Object} [options]
     * @param {boolean} [options.persist=true]
     * @returns {Object}  see _processBatch
     */
    function processAllEnterprises(options) {
        return _processBatch(IQ.getAllEnterprises(), options);
    }

    // =========================================================================
    // 6. BATCH PROCESSING — LOCATION-SCOPED
    // =========================================================================

    /**
     * Processes all eligible enterprises at a single location.
     *
     * Same semantics as processAllEnterprises, but restricted to
     * enterprises whose locationId === locationId. Ineligible enterprises
     * at the location are skipped by the eligibility gate in
     * _processBatch, not by a pre-filter here. The caller does NOT need to
     * filter by status.
     *
     * Scope: this method matches the settlement's OWN location. It does
     * NOT walk the location subtree. A caller that wants subtree-wide
     * processing must resolve the subtree itself and either call this
     * method per location or call processAnnualEnterprise per enterprise.
     * See LOCATION-SCOPED SCOPE in the module header.
     *
     * Returns the same result shape as processAllEnterprises. The
     * locationId is included in the result for the caller's convenience;
     * it is not part of the shared _processBatch shape.
     *
     * @param {string} locationId
     * @param {Object} [options]
     * @param {boolean} [options.persist=true]
     * @returns {Object}  _processBatch result plus { locationId }
     */
    function processEnterprisesForLocation(locationId, options) {
        if (typeof locationId !== 'string' || locationId.length === 0) {
            return {
                success: false,
                attempted: 0,
                processed: 0,
                skipped: 0,
                failed: 0,
                results: [],
                failures: [{
                    reason: 'locationId is required'
                }],
                persist: null,
                locationId: null
            };
        }

        var enterprises = IQ.getEnterprisesByLocation(locationId);
        var result = _processBatch(enterprises, options);
        result.locationId = locationId;
        return result;
    }

    // =========================================================================
    // 7. EXPORTS
    // =========================================================================

    window.IndustryProcessor = Object.freeze({
        processAnnualEnterprise: processAnnualEnterprise,
        processAllEnterprises: processAllEnterprises,
        processEnterprisesForLocation: processEnterprisesForLocation
    });

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.IndustryProcessor;
    }
})();
