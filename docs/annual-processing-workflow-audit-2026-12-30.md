# ANNUAL-01 Full Annual Processing Workflow

**Date:** 2026-12-30  
**Status:** Implemented; explicit household-year propagation regression added. Full CI verification pending.

## Findings

The annual processor was exported but had no user-facing entry point. The existing processor also omitted the annual Industry and Settlement processors, despite both domains exposing coordinated annual batch APIs.

## Implemented

- Added `AnnualProcessing.html` as a dedicated annual simulation page and linked it from the Dashboard.
- Added an explicit selected-year action with confirmation, a visible running state, and a structured report for domain totals, persistence status and partial failures.
- The preview is descriptive only. It deliberately does not invoke `dryRun`, because legacy annual stages do not consistently honour dry-run semantics and can mutate world data.
- Added a durable per-year attempt record to `masterData.data.annualProcessingRuns`. The lock is saved before annual stages begin. A failed preflight save aborts before processing. Any later attempt for that year is rejected, including after a partial run or final save failure, because retrying could duplicate side effects.
- Added Industry and Settlement annual processing to the coordinated pipeline.
- Industry annual processing accepts and propagates an explicit year, rather than silently using the current global year.
- Household annual processing now receives the orchestrator's selected year explicitly. Previously the orchestrator called `processAnnualEconomy(household.id)`, allowing the household module to fall back to the current global year during a historical annual run.
- Added Node regression tests for lock persistence, duplicate-attempt rejection, preflight save failure, page wiring, local script references, inclusion of the Industry and Settlement stages, and explicit year propagation to each household annual processing call.

## Processing stages

Character aging and mortality; character salaries; private-school tuition; Education learning and graduation readiness; apprenticeship progression; Education finance; Government salaries; household tax collection; Industry annual economics; household annual economy; residence vacancies; and Settlement annual finance.

The workflow does not change the world's current year. It processes the selected year only.

## Safety and recovery

The coordinated workflow spans multiple domain-owned persistence boundaries. It is not a single global transaction. The annual attempt lock prevents accidental repeat execution after partial completion. If a report contains failures, the user should inspect the report and restore a backup before attempting manual recovery. A failed final save is reported as non-durable; the lock may remain only in memory while the previously saved record remains `started`.

## Verification

- Added `tests/annual-processing-workflow.test.js`.
- Confirmed every local script referenced by `AnnualProcessing.html` exists in the repository tree.
- GitHub Actions results were not available for the latest commits at the time this audit was written. Do not treat Node, Chromium or Pages verification as passed until a workflow run confirms them.
