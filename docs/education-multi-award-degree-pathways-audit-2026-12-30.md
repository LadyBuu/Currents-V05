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

The full Node suite passes **512/512** and the Chromium suite passes **86/86**, with one separately tracked Story Organiser interoperability test skipped, in [GitHub Actions run 52869126035](https://github.com/LadyBuu/Currents-V05/actions/runs/52869126035). The targeted browser regression creates an institution, opens its details, enters the degree manager, creates an earlier mandatory award and final award, and confirms both survive a page reload. Node tests cover staged award normalisation, legacy single-award compatibility, duplicate-year rejection, progression timing, credit requirements and award persistence.

## Remaining verification boundary

The award is only recorded when the annual Education progression pipeline processes the student and the stage's required credits have been completed. Manual edits to a student's declared degree year do not independently grant awards. This preserves the annual progression transaction as the authority for award timing.