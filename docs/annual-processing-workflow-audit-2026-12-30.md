# ANNUAL-01 Full Annual Processing Workflow

**Date:** 2026-12-30  
**Status:** Supported annual stages implemented; preflight and household enumeration corrected. Resident tax collection and residence-vacancy processing remain explicitly excluded because no supported annual operation exists for either.

## Findings

The annual processor was exported but had no user-facing entry point. The existing processor also omitted the annual Industry and Settlement processors, despite both domains exposing coordinated annual batch APIs.

## Implemented

- Added `AnnualProcessing.html` as a dedicated annual simulation page and linked it from the Dashboard.
- Added an explicit selected-year action with confirmation, a visible running state, and a structured report for domain totals, persistence status and partial failures.
- The preview is descriptive only. It deliberately does not invoke `dryRun`, because legacy annual stages do not consistently honour dry-run semantics and can mutate world data.
- Added a read-only prerequisite preflight before the durable per-year attempt record is written. Missing modules, invalid configuration, and already-attempted years are reported without consuming the year lock.
- The annual coordinator now enumerates households through `HouseholdQueries.getAllHouseholds`; `HouseholdState` is used only for canonical record access through its internal facade. The previous call to a non-existent `HouseholdState.getAllHouseholds` caused annual household processing and stale salary reconciliation to fail.
- The page explicitly excludes resident tax collection and residence-vacancy processing. The GovernmentCommands tax API and ResidenceSystem annual vacancy API do not exist; the UI no longer presents them as included work or reports zero tax as if collection had completed.
- Added a read-only preflight to the page before confirmation. It prevents the durable one-run lock from being written when required dependencies are unavailable.
- Added Industry and Settlement annual processing to the coordinated pipeline.
- Industry annual processing accepts and propagates an explicit year, rather than silently using the current global year.
- Household annual processing now receives the orchestrator's selected year explicitly. Previously the orchestrator called `processAnnualEconomy(household.id)`, allowing the household module to fall back to the current global year during a historical annual run.
- Added Node regression tests for lock persistence, duplicate-attempt rejection, preflight save failure, page wiring, local script references, inclusion of the Industry and Settlement stages, and explicit year propagation to each household annual processing call.

## Processing stages

Character life-state snapshot (read-only, no new mortality roll); character salaries; private-school tuition; Education learning and graduation readiness; apprenticeship progression; Education finance; Government salaries; Industry annual economics; household annual economy; and Settlement annual finance. Resident tax collection and residence-vacancy processing are not included.

The workflow does not change the world's current year and does not generate mortality. It processes the selected year only. Education progression is currently restricted to the current world year.

## Safety and recovery

The coordinated workflow spans multiple domain-owned persistence boundaries. It is not a single global transaction. The annual attempt lock prevents accidental repeat execution after partial completion. If a report contains failures, the user should inspect the report and restore a backup before attempting manual recovery. A failed final save is reported as non-durable; the lock may remain only in memory while the previously saved record remains `started`.

## Verification

- Added `tests/annual-processing-workflow.test.js`.
- Confirmed every local script referenced by `AnnualProcessing.html` exists in the repository tree.
- GitHub Actions results were not available for the latest commits at the time this audit was written. Do not treat Node, Chromium or Pages verification as passed until a workflow run confirms them.
