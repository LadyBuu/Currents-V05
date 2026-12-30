# Unified integrity diagnostics contract

**Status:** Phase 2 broad implementation complete; representative clean, malformed and partially missing legacy/imported-world fixtures are covered; exhaustive historical-format coverage remains out of scope  
**Owner:** `js/core/integrity.js` and the Diagnostics page  
**Plan:** [Repository audit and remediation plan](repository-audit-action-plan.md)

## Purpose

The integrity report checks whether canonical records and live relationships are internally consistent. It is separate from the completeness checklist: a character can be incomplete without being corrupt, and a record can be fully populated while pointing to a missing entity.

## Public API

`window.DataIntegrity.audit()` and the compatibility alias `window.auditDataIntegrity()` return a report. The operation is read-only and does not persist or mutate canonical data. It requires the core accessors and, when settlement records exist, the pure Settlement government/feature/law/fiscal definitions plus government/fiscal rules, plus Crime constants when Crime or Vendetta records exist.

The report shape is:

- `version`: report contract version.
- `generatedAt`: ISO timestamp.
- `summary`: total, critical, errors, warnings, and validatorsFailed.
- `issues[]`: stable code, severity, domain, explicit `domainOwner`, record type/ID/label, field, target ID, message, `repair`/`repairStatus` disposition, and historical flag.

Severity meanings:

- `critical`: identity ambiguity such as duplicate IDs within one canonical collection.
- `error`: a broken live reference, malformed canonical record, or hierarchy/genealogy cycle.
- `warning`: a contradictory relationship that requires a domain decision rather than a deterministic cleanup.
- A validator that throws produces an explicit `validator-failed` error. A failed check is not silently reported as a clean result.

## Checks currently enabled

| Domain | Checks |
|---|---|
| Identity | Missing/non-string IDs and duplicate IDs within characters, places, households, roles, ranks, cultures, religions, educational institutions, enterprises, enterprise types, government departments/types, governments, household positions/assignments, residences, worship places, location types, relationships, parent-child edges, pregnancy records, surrogacy arrangements, and adoption records |
| Locations | Character `currentLocationId`; place parent references/cycles; government department and enterprise locations |
| Relationships | Canonical relationship participant A/B references |
| Family | Parent/child edge references and genealogy cycles; pregnancy, surrogacy, and adoption character links |
| Households / residences | Household member and department-head references; character↔household reciprocity; duplicate membership; household position/department/role and assignment/character/position links; assignment date and active-duplicate checks; household/residence-unit reciprocity; orphaned unit occupancy; multiple active units; household enterprise reverse links |
| Government | Character rank assignments; active ranks; department locations/parents/cycles; position rank/role/parent links and cycles; assignment character/position links and required fields; assignment date ranges and duplicate active appointments; government type/allowed-rank links; active place leader references, rank eligibility, term dates, uniqueness and `leaderId` reciprocity |
| Culture | Place primary culture; character culture; culture location and religion associations |
| Religion | Character religion; religion location/active-leader/worship links; worship-place religion/location/head-clergy/clergy links |
| Education | Institution location/religion/owner; curriculum item shape and role links; active student/teacher/headmaster rosters; student enrollment/progress/attendance; character-side education and subject-progress schemas; reciprocal active institution/character enrolment; teacher-to-curriculum links; taught-role links; numeric settings |
| Industry | Enterprise type, location, owner type/ID, and worker links; household enterprise reverse links |
| Settlements | Location-keyed settlement records; rank/specialization-role references; government and justice enums; active/non-deprecated state religion; theocratic law policy; watch configuration; fiscal ranges and budget allocations; civil law structure/enums/crime mappings/duplicate IDs and names; disaster/crime impact snapshots; demolition history; feature IDs and duplicate features |
| Crime / Vendetta | Crime solved-state/date and record-shape invariants; historical perpetrator/victim/location IDs surfaced as provenance warnings; Vendetta status/death/escalation/resolution invariants; unresolved vendetta household links as live references; resolved household and participant/death actor IDs preserved as historical provenance |
| Disasters | Record/year and structural-damage lifecycle; destruction-list shapes and count/list consistency; historical location IDs surfaced as provenance warnings |
| EventLog | Canonical record IDs, year, category/type/message, subject arrays and timestamp shape; subject IDs remain historical snapshots and are not live-reference cleanup targets |
| Roles | Character profession role references; apprenticeship master/apprentice references and contradictions |

Duplicate detection is per collection. It does not claim that IDs must be globally unique across unrelated entity types. The Diagnostics page loads `accessors.js`, `settlement-government-definitions.js`, `settlement-government-rules.js`, and `settlement-feature-definitions.js` before `integrity.js`.

## Historical and reusable data

The character-current-location check validates `characters[].currentLocationId`; other active location links are checked by their owning domain rules. Location IDs in event logs, crimes, disasters, vendettas, and other historical snapshots are deliberately not treated as live references. Historical records are provenance and are not candidates for automatic deletion. Reusable definitions and their historical use are not rewritten by the integrity report.

## Repair policy

No repair is applied from the Diagnostics report. The legacy repair functions in `integrity.js` mutate data immediately and do not yet provide a complete preview/transaction contract. They are intentionally not exposed through the public report API or wired to UI controls.

A future repair workflow must:
1. Show the exact records and fields that will change.
2. Distinguish deterministic repairs from choices requiring domain authority.
3. Preserve historical prose and snapshots.
4. Execute through domain command boundaries and a coordinated transaction.
5. Verify the resulting world before persistence.
6. Restore all affected state on failure and report whether durable restoration was confirmed.

## Known coverage limits

This is the first unified report, not yet an exhaustive schema-wide foreign-key validator. Older/imported Education and Government fixtures, Government eligibility snapshots after position requirements change, Settlement disaster/crime-impact/demolition history structure, Disaster victim and location provenance, EventLog record semantics, and any remaining domain-specific associations still require source-backed inventory and fixtures. Active place-level `leaderAssignments` are canonical and are validated; inactive leader history is deliberately excluded. Crime actor/location IDs and resolved Vendetta participant/household/death IDs are historical provenance; only unresolved Vendetta household links are live dependencies. Disaster lifecycle semantics still require source-backed resolution. EventLog retention is separately specified as a bounded recent-history window in [EventLog retention policy](event-log-retention-policy.md).

The completeness checklist remains a separate set of quality prompts (for example missing birth year or gender). Those are not automatically classified as integrity errors. Representative legacy/imported-world fixtures now cover omitted optional collections, dangling live references, historical EventLog subjects, malformed collection/record shapes, stable issue identities and read-only behaviour. These fixtures demonstrate resilience for the covered shapes, not compatibility with every historical export version.

Every new persisted reference field must be classified as live, historical, reusable, or intentionally detached and added to the validator or an explicit exclusion with regression fixtures.
