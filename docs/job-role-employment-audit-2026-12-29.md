# Job and Role Employment Audit

**Date:** 2026-12-29  
**Repository:** `LadyBuu/Currents-V05`, branch `main`  
**Status:** Source-level audit complete; subsequent implementation now fixes enterprise wage-override aggregation and adds its regression coverage.

## Executive finding

Settlement employment statistics are not yet a complete census of work in the world. The query aggregates enterprise workers, active self-employed people by work location, and active household service workers by the employer household's location. Several other domains maintain genuine employment or appointment records, but they are not projected into Settlement employment. The enterprise aggregation now consumes the per-worker wage total already calculated by the Industry domain, including individual wage overrides.

The audit distinguishes four things that must not be conflated:

1. **Employment:** a person works for an identifiable employer, with active/ended dates or status.
2. **Appointment or office:** a person holds a position. It may be paid employment, unpaid public service, honorary office or leadership.
3. **Profession or role:** a character has an occupation/skill identity. This is not, by itself, proof of a current job or employer.
4. **Training relationship:** an apprenticeship or teaching relationship. It is not automatically paid employment.

No wage should be inferred merely because a role, office or appointment exists.

## Domain inventory

| Domain / manager | Canonical records found | Employment classification | Current Settlement coverage | Finding |
|---|---|---|---|---|
| Industry / enterprises | Enterprise `workerList`, `workerWages`, employment history, active worker count | **Confirmed paid employment** | Included, with per-worker wage aggregation | Existing source of truth. Settlement now consumes Industry's `totalWages` calculation, preserving individual wage overrides. |
| Government | Department position assignments with start/end years; position salary tiers and overrides | **Employment/appointment; annual G salary requirements** | Included in worker counts and annual wage totals | Active appointments are resolved against their effective year. Position salary is calculated using the relevant appointment's service duration, including appointments with a future end year. Settlement reports annual G salary requirements but does not disburse or schedule recurring Government payroll. |
| Household service | Ongoing `service` relationship between employer and servant, with start/end years and wage metadata | **Active employment; paid status depends on wage** | Included in headcount and annual payroll by employer household location | Settlement reads canonical active service relationships, resolves the employer's household location, and counts each servant once. Household staff membership is not counted separately. Service wage metadata is treated as annual G under the shared salary contract and included in job-level payroll.
| Household staff positions | Household staff position definitions and dated character assignments | **Appointment/staff duty; pay not modelled on the position assignment** | Not included | Position assignment records do not define a wage. Adding a required profession explicitly creates it with salary disabled and zero base salary. Do not count as paid work without a separate pay rule. |
| Education | Institution teacher roster (`inst.teachers`) with subject and hired year; headmaster appointment with start year and history | **Confirmed institutional appointments; pay status unspecified** | Not included | Teacher and headmaster records are real work appointments, but neither carries individual salary/payroll fields. The flat operating-cost allowance of 15 per teacher is an institutional cost, not a teacher wage. |
| Religion | Place-of-worship head-clergy and clergy character references | **Religious office/leadership; employment status unknown** | Not included | These are references, not dated employment contracts. They do not establish employer-specific role assignments or wages. Needs a policy decision and the institution-linked role model before paid clergy can be counted. |
| Roles / professions | Role definitions with base salary; character profession records with base/custom salary, salary history and `paysSalary` | **Occupation/role metadata, not necessarily a job** | Not included directly | A character can hold a profession without an employer or current appointment. Salary metadata must not be treated as an active job by itself. Profession provenance's `institutionId` records where a profession was learned, not who employs the character. |
| Character employment history | Character-level records with employer ID/name, role, start/end dates, type, salary, currency and payment frequency | **Generic employment record, including self-employment type** | Not included | The existing schema already accepts `employmentType: self_employed`, but incorrectly requires an employer ID/name. The record also lacks a work-location field, so independent work cannot be allocated to a settlement. This is being corrected by allowing employer-free self-employment with an explicit `workLocationId`. It must not be merged blindly with domain records or the same job will be counted twice. |
| Apprenticeship | Master/apprentice relationship by role, ongoing/completed/terminated lifecycle and skill progression | **Training relationship** | Not included | No wage/payroll field was found in the apprenticeship relationship contract. Exclude from employment by default; allow a separate paid apprenticeship contract only if explicitly modelled later. |
| Settlement | Enterprise worker/wage aggregate, self-employed Character employment-history records, household service relationships and Government assignments | **Read-only economic projection** | Enterprise, self-employed, household service and Government employment included; Education remains excluded pending salary policy | `SettlementEmploymentQueries.getEmployment()` counts active self-employment by `workLocationId`, includes it in private employment, and avoids double-counting people already on enterprise worker rosters. Self-employed earnings remain separate from employee wage totals. Household service and Government salaries contribute to annual G job-level payroll, while person-level wage-earner counts are deduplicated across concurrent jobs. |

## Important implementation details

### Industry

Industry is the only inspected domain with a complete worker-level employment lifecycle: add worker, assign wage, update wage, remove worker and preserve employment history. `IndustryQueries.getEnterpriseSummary()` calculates `totalWages` by resolving each worker's override before falling back to the enterprise base wage.

The earlier enterprise wage-override aggregation defect has been fixed: Settlement now consumes Industry's calculated `totalWages`, preserving individual worker wage overrides. Active self-employed people are counted separately by `workLocationId`; their earnings are not treated as employee wages. Government appointment salaries are also included as annual G payroll. Concurrent jobs preserve job-level payroll while the wage-earner denominator deduplicates people.

### Government

Government assignments are dated and can be ended. Position salary is calculated from priority, location/prosperity, experience and salary overrides, and its output is an annual G amount. Settlement now includes active appointments in its annual wage totals and uses the appointment's own start year for experience calculation. The payment helper credits the assigned character's household, but assignment and payment are separate operations. It does not establish a recurring payroll ledger or durable payment history. Government salary expenditure stored on Settlement remains separate from individual employment aggregation.

The employment design must distinguish:
- filled positions from paid employees;
- salary requirement/budget from actual salary paid;
- one-time assignment payment from recurring payroll;
- active appointments from historical ended assignments.

### Household

The service relationship is the canonical service record. Its metadata includes wage and contract details, and the domain supports wage adjustment, promotion and termination. Settlement now counts active service relationships by resolving the employer character's household and using that household's location. It deduplicates servants already counted as enterprise workers or self-employed people. A related household `staff` member record may be created for roster display; that roster entry is not a second job. Service wage amounts are treated as annual G values under the shared salary contract and included in Settlement payroll. Job-level wages are retained for concurrent service appointments while person-level employment and average-wage counts are deduplicated.

Household staff-position assignments are a separate feature. They currently record who holds a position and when, but the position assignment itself does not contain wage terms. The default profession added for such an assignment explicitly has `paysSalary: false`.

Household annual expenses now use the actual annual G wages on active service relationships for that employer household. The former flat expense of 8 per staff roster member has been removed; staff-position appointments without an explicit wage contract create no payroll expense.

### Education

Teacher hire/fire records and headmaster appointment/term history are institution-specific. Teachers have no salary field in their roster records. Headmasters likewise have no salary field in the appointment record. Education operating-cost calculations include 15 per teacher, but that is not an individual payroll record. Education needs an explicit salary policy before these appointments can contribute to wage totals.

### Roles and religion

Role base salaries are defaults attached to role definitions. Character profession records copy salary settings and have a `paysSalary` flag, but assigning a profession is not necessarily hiring someone. The inspected role salary fields also need a defined pay-period contract before they can be compared or annualised with other wages. There is no general employer/institution reference on the profession assignment. Religion's clergy references do not bridge that gap.

The existing ROLE-EMP-01 model is therefore still necessary. It should connect a held role to a specific employer/institution without reusing the education/provenance institution reference.

## Other domains reviewed

- **Apprenticeship:** ongoing master/apprentice relationships represent training and skill progression. No wage contract was found; exclude by default.
- **Character:** generic employment history exists and can represent jobs from any domain, but it is not the canonical record for the inspected manager-specific appointments.
- **Settlement:** employment and wage totals are sourced from enterprise summaries, self-employment records, household service relationships and Government appointments. Education remains excluded until teacher/headmaster salary terms are explicit.
- **Culture, Religion, Government, Education, Household, Role, Industry and Settlement manager source files:** reviewed for explicit staff rosters, appointments, employment records and wage settings. No additional confirmed paid-employment source was identified in the inspected Culture domain. Religion clergy remains a classification gap, not confirmed paid employment.

This is a source-level inventory of the current manager/domain model, not proof that every possible custom role or user-authored employment-history record is automatically represented.

## Required implementation path

1. **Character employment foundation:** support self-employment as a first-class employment record without a fictitious employer, with an explicit work location. The existing `self_employed` employment type is retained; no separate boolean is needed because the dated employment record provides history and supports concurrent jobs. Self-employed earnings must remain distinguishable from employee wages.
2. **ROLE-EMP-01:** implement employer-linked role appointments for institutions and organisations, including employment dates/status and explicit paid/unpaid semantics. This is needed for clergy and other institution-specific roles, and to make Government's appointment/pay model reusable.
3. **EMP-AGG-01:** build a read-only Settlement employment projection over canonical domain records:
   - enterprise workers, preserving per-worker wage overrides;
   - active Government appointments with annual G salary requirements;
   - household service relationships, counting each servant once by employer household location and including annual G wages in job-level payroll;
   - Education teacher and headmaster appointments once salary policy is defined;
   - any other confirmed employer-linked role records.
4. **ROLE-JOB-AUDIT-01:** this inventory is complete for the reviewed source domains. Revisit only when a new manager introduces a staff/appointment model or implementation exposes a previously uninspected source.
5. Add person-level deduplication for employment rate/headcount while preserving job-level payroll totals for people with multiple concurrent jobs.
6. Keep unpaid, honorary, voluntary and training relationships separate from paid employment. Report appointments separately where useful rather than inventing wages.

## Acceptance and verification boundary

- Source inspection identified that `self_employed` was already an allowed employment type but could not be saved without an employer. CharacterCommands now allows employer-free self-employment when a work location is supplied. The employment integrity validator checks that contract, and annual-income projections retain the work location. Settlement now counts active self-employed people by work location, deduplicates them against enterprise worker rosters, and keeps their earnings separate from employee wages. It also counts active household service relationships by the employer household's location, deduplicating against enterprise and self-employment headcounts; household service wages are annual G amounts and now contribute to job-level wage totals. Character Manager → Skills → Employment now supports adding, ending and removing dated employment records, including self-employment without an employer.
- No payroll disbursement behaviour was changed.
- No tests were run because this audit changed documentation only.
- The enterprise wage-override aggregation defect is fixed and covered by a regression test. The new test is part of the Settlement employment regression suite.
- Domain owners remain responsible for their canonical records. Settlement must consume projections and must not mutate contracts or appointments.
