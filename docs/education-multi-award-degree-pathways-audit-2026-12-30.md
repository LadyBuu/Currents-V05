# EDU-03 Mandatory Multi-Award Degree Pathways

**Date:** 2026-12-30

## Implemented model

Degree programmes now support an ordered `awards` sequence. Each award stage defines the programme year, qualification level and formal award title. The final stage is always the programme's terminal qualification. Existing degree records that only contain `qualificationLevel` and `qualificationTitle` remain compatible and are treated as a single final award.

## Progression and award rules

- Award stages are ordered by programme year; duplicate years and invalid stage years are rejected.
- A stage is only considered once the student's declared degree year reaches its award year and the required non-optional credits through that stage have been earned.
- Each stage is recorded once in `qualificationAwards`, with both the programme year and calendar year of award.
- Students entering a programme after an earlier award stage do not receive that earlier award retroactively.
- Qualification award history is persisted to the character's education record and exposed through student and graduate projections.
- The final programme award remains compatible with the existing graduation record and transaction.

## Editor

The degree programme create/edit workflow now accepts earlier mandatory awards as one line each in `year | qualification level | award title` format. The final award continues to use the existing final qualification fields. The editor displays the number of award stages.

## Migration and compatibility

No destructive migration is required. Existing single-award degree records are interpreted as one terminal award at `durationYears`; the annual pipeline also applies this fallback when reading legacy records that have not yet been edited and normalised.

## Verification

GitHub Actions Node regression verification on the latest implementation reports **394 passed, 1 failed**. The sole failure is the pre-existing ANNUAL-01 stale UI text assertion, unrelated to Education. Chromium browser-storage verification is still running through the CI environment's Chromium installation step; the new award editor has not yet received a completed browser run. The degree model tests cover staged award normalisation, legacy single-award compatibility and duplicate-year rejection. Final acceptance remains conditional on CI and a targeted annual progression regression for stage award timing and persistence.

## Remaining verification boundary

The award is only recorded when the annual Education progression pipeline processes the student and the stage's required credits have been completed. Manual edits to a student's declared degree year do not independently grant awards. This preserves the annual progression transaction as the authority for award timing.