# Institution-Linked Role Employment Architecture

**Status:** Proposed architecture. No role-employment schema or UI migration is implemented by this document.
**Backlog:** ROLE-EMP-01, with the Education payroll boundary in EMP-AGG-01.
**Scope:** Reusable employer-linked appointments for institutions, organisations and places of work.

## 1. Problem

The repository has several adjacent concepts that currently do not form one employer/appointment model:

- `RoleState` defines roles and their base salary information.
- Character profession assignments describe a character's profession, training provenance and salary participation. Their institution reference is educational provenance, not necessarily the character's employer.
- Character employment history already stores employer name/ID, work location, role, start/end dates and salary information, but it does not identify the employer domain or link back to a source-manager appointment.
- Education stores teacher rosters and headmaster terms.
- Religion stores clergy and head-clergy character references against places of worship. These references do not themselves create employment or wage records.
- Government has its own dated department-position assignments and annual salary calculation.
- Settlement reads employment aggregates, but source-specific appointments must be integrated deliberately.

A priest assigned to a particular church is not the same thing as the religion's overall leader. The same distinction applies to other organisation-wide leadership roles and institution-level appointments.

## 2. Recommended model

Extend the existing Character employment-history record as the canonical employment contract. Do not introduce a second independent employment database. Domain managers retain their role-specific roster/appointment records, but those records reference the canonical employment record by ID.

This reuses the existing employment-history API and avoids maintaining two independent salary/date histories for one job.

### 2.1 Canonical employment record

Proposed additional fields:

```js
{
  id: 'employment-id',
  characterId: 'character-id',
  roleId: 'role-id',
  roleName: 'Priest',
  employerType: 'place_of_worship',
  employerId: 'worship-place-id',
  employerName: 'St Marys',
  workLocationId: 'location-id',

  startYear: 1430,
  endYear: null,
  status: 'active',

  compensationType: 'unpaid', // paid | unpaid | unknown
  annualSalaryG: null,
  salaryHistory: [
    // { effectiveYear: 1430, compensationType: 'paid', annualSalaryG: 240 }
  ],

  sourceDomain: 'religion',
  sourceRecordId: 'clergy-appointment-id'
}
```

The example is illustrative, not a proposed default salary or policy.

**Required identity and linkage**
- `characterId`: the employee.
- `roleId`: a role definition where one exists. A custom role label may be retained for legacy/unsupported roles.
- `employerType` and `employerId`: typed, stable employer reference. A bare ID is not sufficient because IDs can overlap across domain collections.
- `sourceDomain` and `sourceRecordId`: the domain record that owns the appointment-specific metadata. These allow validation and repair without guessing.

**Dates and status**
- Use simulation `startYear` and `endYear` for institution appointments whose source data is year-based. Do not invent a month or day by converting a year such as 1430 into 1430-01-01.
- An end year is inclusive, matching the existing year-aware relationship and Government assignment query semantics.
- Reassignment ends the previous employment record and creates a new one. It must not overwrite the old employer or dates.
- Suspension and reinstatement need dated status history if they affect historical snapshots. A current mutable `status` alone is not enough for backdated queries.

**Compensation**
- All new salary amounts are annual G amounts.
- Do not use legacy `paymentFrequency` to reinterpret new annual salaries. Existing frequency-bearing Character employment records retain their current compatibility behaviour.
- `compensationType` distinguishes paid, unpaid and unknown terms. A missing salary must not silently become a paid zero-salary role.
- Salary changes are effective-year records in `salaryHistory`, not destructive replacement of the current salary.
- Payroll reporting and actual disbursement remain separate. This model records an employment obligation; it does not automatically transfer money.

### 2.2 Employer types

Start with a small, explicit resolver registry:

| Employer type | Canonical source | Example target |
|---|---|---|
| `education_institution` | Education institution | Teacher, headmaster |
| `place_of_worship` | Religion place of worship | Priest, clergy member |
| `government_department` | Government department | Department officer |
| `enterprise` | Industry enterprise | Employee |
| `household` | Household | Household service worker |
| `other_institution` | Explicitly registered institution | Future role types |

Each resolver validates that the referenced employer exists and returns its display name, location and Settlement ownership classification. Do not infer employer type from a name or from a character's profession.

### 2.3 Domain appointment references

Domain managers continue to own appointment-specific details and reference the canonical employment record:

- Education teacher roster entries reference `employmentId`; the roster continues to store subject/teaching assignment details.
- Education headmaster terms reference `employmentId`; the term remains separate from an institution's owner or founder.
- Religion clergy entries reference `employmentId` and a specific place-of-worship ID.
- Religion-wide leadership remains a separate organisation-level leadership relationship. It is not automatically an employment record and must not be conflated with a priest's church assignment.
- Government assignments can initially remain their existing canonical dated records and be exposed through an adapter. Do not create duplicate Character employment records for Government until an explicit migration plan and payment-history boundary are agreed.
- Existing Character employment records remain valid and are exposed by the same query surface.

## 3. Role catalogue changes

Add optional assignment-target metadata to role definitions:

```js
{
  id: 'priest',
  name: 'Priest',
  assignmentTargetTypes: ['place_of_worship'],
  compensationPolicy: 'optional'
}
```

Suggested policies:
- `paid_by_default`: role salary is offered as the initial annual G amount, subject to employer override.
- `unpaid_by_default`: no wage is created unless an employer explicitly adds one.
- `optional`: the employer chooses paid or unpaid terms.

The role catalogue must not silently turn every role with a base salary into a paid appointment. Employer-specific terms may override role defaults, and the final annual G amount is stored on the employment record.

## 4. Query surface

Add a read-only `RoleEmploymentQueries` facade over canonical Character employment records and adapters for existing domain appointment sources.

Required methods:

- `getForCharacterAtYear(characterId, year)`
- `getForEmployerAtYear(employerType, employerId, year)`
- `getForLocationAtYear(locationId, year)`
- `getPayrollForEmployerAtYear(employerType, employerId, year)`

Query rules:
- Use dated intervals, not current mutable status, to determine whether an appointment existed in a selected year.
- Use the latest salary-history entry effective on or before that year.
- Return defensive projections; do not mutate canonical records.
- Return job-level payroll for every paid appointment.
- Deduplicate person-level headcounts by character ID across concurrent jobs.
- Do not count unpaid or unknown-compensation appointments as wage earners.
- Do not infer a salary for legacy appointments with no recorded salary.

Settlement should consume these projections and remain read-only. Source managers own appointment creation, changes and termination.

## 5. Command and transaction boundaries

Use a shared appointment service to coordinate cross-domain changes:

1. Validate the role's allowed employer types.
2. Resolve and validate the employer reference.
3. Validate the character and appointment interval.
4. Create the Character employment record.
5. Create or update the source-domain roster/appointment with the returned employment ID.
6. Persist both changes through one transaction boundary.
7. Roll back both sides if either mutation or persistence fails.

Ending an appointment must close the canonical employment record and update the domain-specific roster in the same transaction. Reassignment must end the previous record and create a new record; it must not rewrite history.

Do not let Education, Religion or other managers write directly into another manager's storage arrays. Use command APIs and shared transaction infrastructure.

## 6. Migration strategy

Migrations must preserve source records and must not invent dates, salaries or employers.

1. Add the employment record fields and year-aware query surface without changing existing records.
2. Add optional `employmentId` references to Education and Religion appointment records.
3. Migrate only appointments with enough information to create a faithful employment record:
   - Education teachers have a hired year, so a year-based start can be preserved.
   - Headmaster terms already have start/end years and can be preserved.
   - Clergy references without appointment dates or compensation remain legacy/unresolved until the user supplies a reliable start year and paid/unpaid policy.
4. Preserve legacy arrays and provide a compatibility reader during transition.
5. Do not migrate Government assignments into duplicate Character employment records in this phase; expose them through a query adapter.
6. Verify repeat migration, rollback, reassignment, termination and historical-year reads before removing any compatibility path.

## 7. UI workflow

For a role that supports institution employment:

- The user selects a character, role and valid employer.
- The employer picker is filtered by the role's `assignmentTargetTypes`.
- The form records start year, optional end year, and explicit paid/unpaid/unknown compensation.
- Paid appointments require a valid non-negative annual G salary or an approved role default.
- The UI displays the employer and institution separately from the religion/organisation-wide leader.
- Reassignment and termination preserve the previous employment record and its salary history.

A place-of-worship appointment should therefore read as: character X holds role Y at worship place Z. It must not replace the religion's leader record.

## 8. Acceptance tests

- A priest can be assigned to one place of worship within a religion without changing the religion-wide leader.
- A role that targets an education institution cannot be assigned to an unrelated employer type.
- Invalid or missing employer IDs are rejected.
- Paid and unpaid appointments have explicit, distinguishable compensation states.
- Annual G salary and salary changes resolve correctly for historical years.
- Concurrent appointments produce separate job-level payroll but one person-level headcount.
- Ending or reassigning an appointment preserves its historical interval and source reference.
- Domain-specific appointment records and Character employment records remain consistent after failure/rollback.
- Government appointments remain single-sourced through the Government adapter.
- Legacy employment records, clergy references and institution rosters remain readable during migration.
- Settlement consumes read-only projections and does not disburse wages as part of employment reporting.

## 9. Decisions required before implementation

1. **Role salary defaults:** should a role's base salary automatically become the initial employer salary, or should each employer explicitly choose paid/unpaid terms? Recommendation: use the role's `compensationPolicy` to control this; never infer paid status from a salary value alone.
2. **Leadership:** should organisation-wide leaders ever be paid through this model, or remain a separate leadership relationship with optional employment linkage? Recommendation: keep leadership separate; add a separate employment record only when the person also holds a paid role.
3. **Legacy clergy:** what should happen to existing clergy references with no start year or pay data? Recommendation: keep them as legacy/unresolved, without inventing employment dates or salaries.
4. **Suspension:** should suspended appointments remain in headcount but leave payroll, or be excluded from both? Recommendation: retain the appointment in historical records, exclude it from active headcount and payroll for suspended years.
5. **Employer coverage:** confirm whether all employer types in Section 2.2 are required in the first implementation, or whether the first release should cover Education and places of worship only.
