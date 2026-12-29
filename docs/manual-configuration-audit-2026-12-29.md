# Manual Configuration and Feature-Gap Audit

**Audit date:** 2026-12-29  
**Repository:** `LadyBuu/Currents-V05`, branch `main`  
**Scope:** Whole Currents Manager application. This audit focuses on data that a user should be able to choose, configure, or maintain manually but currently has no usable editor. Automatic calculations are not treated as missing controls. Simulation gaps, transaction defects, and verification gaps are recorded separately.

## Executive findings

The managers are substantially more complete than a surface scan of their HTML suggests: most domain forms are generated dynamically by modal and tab modules. A tab's small number of literal HTML controls is not evidence that the domain lacks editors.

The clearest confirmed manual-configuration gaps are in **Settlement Manager**:

1. A settlement's government type can be changed through `SettlementGovernmentCommands.setGovernmentType()`, but no Settlement Manager control invokes it. The Data Manager's Government Types tab edits the vocabulary, not the government assigned to a settlement.
2. Budget allocation fields can be changed through `SettlementFiscalCommands.setBudgetAllocation()`, but the visible Budget modal is read-only and the Spending modal is also explicitly read-only. The Economy tab's tax-rate editor does not expose the four allocation fields.
3. Direct settlement-rank assignment exists through `SettlementRankCommands.setSettlementRank()`, but the Overview exposes only the eligibility-based one-step Upgrade action. Whether direct rank override should be a normal user control is a product decision, not an automatic conclusion.

Several earlier claims about Settlement Manager need correcting:
- Civil laws are not missing: the Government Manager's Civil Laws tab calls `SettlementLawCommands` to add, edit and remove them.
- State religion and religious-law policy are editable in Settlement Manager's Religion tab.
- Tax rates are editable in the Economy tab.
- Justice severity and watch settings are editable in the Justice modal.
- The budget summary and spending display are read-only, but that does not make all fiscal policy read-only: tax policy is editable. The distinct budget-allocation inputs are the missing editor.

## Confirmed manual editor gaps

### SET-01 — Settlement government type has no editor

**Evidence**
- `js/settlement/settlement-government-commands.js` exports `setGovernmentType(locationId, governmentType)`.
- `js/settlement/settlement-government-definitions.js` defines the supported settlement government types: none, monarchy, republic, theocracy, tribal and feudal.
- Settlement Manager exposes state religion and religious-law controls in `js/tabs/settlement-religion-tab.js`, and justice/watch controls through `js/settlement/modals-settlement-economy.js`.
- The reviewed Settlement tabs and modals contain no government-type selector or call to `setGovernmentType`.
- Data Manager's Government Types editor manages government-type definitions; it does not assign a type to an individual settlement.

**Missing UI:** a government-type selector on Settlement Overview or a dedicated Civic/Government section. It must enforce the existing theocracy requirement (a valid active state religion) and display any consequences/rejected transitions before saving.

**Priority:** High. This is a core civic attribute that currently requires direct data editing or an API call.

### SET-02 — Settlement budget allocation has no editor

**Evidence**
- `js/settlement/settlement-fiscal-commands.js` exports `setBudgetAllocation(locationId, allocation)`; the command validates and stores the normalized allocation fields and records `budgetAllocationYear`.
- The Settlement record includes separate allocation inputs: `educationBudget`, `governmentSalaryBudget`, `infrastructureBudget` and `militaryBudget`.
- `js/settlement/modals-settlement-core.js` implements `openBudgetModal()` as a read-only calculated summary.
- `js/settlement/modals-settlement-economy.js` explicitly implements `openSpendingModal()` as read-only. Its comment says spending is set through the annual budget flow.
- The reviewed Settlement UI does not call `setBudgetAllocation()`.

**Missing UI:** an allocation editor exposing the four allocation inputs, their units/validation rules, total or balance constraints, current allocation year, and a preview of the resulting allocation. Keep allocation policy distinct from actual spending and calculated annual expenses.

**Priority:** High. The command and stored fields already exist, but users have no supported way to configure them.

### SET-03 — Direct settlement-rank override is API-only (decision required)

**Evidence**
- `SettlementRankCommands.setSettlementRank()` validates and commits an explicit rank ID.
- Settlement Overview exposes only `upgradeSettlementRank()`, which advances one eligible tier at a time.
- No direct rank selector or override modal was found in the reviewed Settlement UI.

**Decision:** decide whether rank is intended to be entirely progression-managed or whether administrators need to correct/import exceptional worlds manually. If direct overrides are intended, add an explicitly labelled override action with a required reason and a clear distinction from the normal eligibility-based Upgrade action. Until that decision is made, this is a candidate gap, not a confirmed defect.

## Other systems reviewed

The following are source-level reviews of current managers, tabs, command exports and modal entry points. They did not reveal another comparably clear case of a user-facing, manually maintained core field with a write command but no editor. This is not a claim that every form has received exhaustive browser CRUD verification.

| Domain | Current manual configuration surface reviewed | Finding |
|---|---|---|
| Character and family | Identity, location, family, romance, friendship, skills, economy and overview tabs; character, child, family and lifecycle modals | Broad editing surface exists. The remaining gap is workflow verification of modal submissions and family/children flows, not a proven missing core editor. |
| Culture | Details/editor, appearance, mythology, characters and names tabs; culture create/edit modals | Core culture configuration has editor surfaces. No additional API-only manual field confirmed in this pass. |
| Religion | Details, gods, laws, places and followers tabs; religion, god, law, leader and worship-place modals | Core religion configuration has editor surfaces. |
| Location | Place create/edit/delete, hierarchy, leadership and movement workflows; location-type editor in Data Manager | Core location and type configuration has editor surfaces. |
| Government | Details, departments, positions/assignments, economy, history and civil-laws tabs; department/position/government-type modals | Government structures and type definitions have editor surfaces. This does not fill the separate Settlement government-type gap above. |
| Education | Institutions, students, finances, analytics, apprenticeships and history; institution and degree-programme workflows | Most programme and institution configuration exists. A qualification-model limitation is recorded separately below. |
| Household and residence | Household details, members, departments, economy, holdings and activity; residence occupancy, ownership, rental, staff and recurring-payment workflows | Broad editing surface exists, including the newer recurring-payment and employment-history controls. |
| Industry | Enterprise details, type, ownership, workers, leadership, shareholders and financial workflows | Broad editing surface exists. |
| Roles and ranks | Role/category CRUD, assignment, specialisation, apprenticeship and rank-definition management | Core catalogues and assignment workflows have editor surfaces. Settlement's separate direct rank override remains a decision item. |
| Relationships | Romance, friendship, affairs, rivalry, jealousy and professional relationship command families with character/event entry points | No additional missing core editor confirmed. Relationship command coverage still needs workflow verification. |
| Events and disasters | Deaths, births, adoption, surrogacy, disasters, crime, social and educational facets | Manual disaster casualty input and location filters are already implemented. Historical-state handling remains incomplete (see below). |
| Data Manager and diagnostics | Location types, government types, ranks, categories, world patching, integrity report and destructive data tools | Reference catalogues and maintenance controls exist. A dashboard Bulk Importer is explicitly marked Coming soon; see planned work below. |

## Other implementation gaps (not missing manual fields)

These are real gaps, but they should not be confused with missing editor controls.

### EDU-01 — Degree programmes cannot represent mandatory multi-award pathways

The current degree model stores one `qualificationLevel` and one `qualificationTitle` per programme. It cannot represent a single mandatory programme that awards separate qualifications at different stages, such as a Bachelor's award followed by a Master's award. The current schema and graduation flow need a pathway/stage model before this can be configured correctly. See `docs/modules/education/README.md` and `js/education/education-degrees.js`.

### ANNUAL-01 — Full annual processing is not exposed as a complete user workflow

`js/events/annualProcessing.js` exports `processFullAnnualUpdate()` and `processAnnualUpdate()`. The maintenance backlog records that the full annual function is not called by a complete manager workflow; Household's year-by-year economy catch-up is not equivalent to the full annual pipeline. Revalidate call sites and decide where a safe preview/confirm/progress/report workflow belongs. Do not trigger it implicitly from a page load.

### DISASTER-01 — Backdated disasters use current state for some historical effects

The backlog records that later moves and biological children are accounted for, but later marriages and jobs are not consistently excluded when evaluating a disaster in an earlier year. Structural damage also applies to what exists now rather than reconstructing what existed in the disaster year. This is a historical-state modelling defect, not a missing manual input.

### EDU-02 — Education annual processing and graduation are not fully atomic

The annual Education pipeline still spans Education, Character, Role, History, Household and Settlement mutations without one complete transaction boundary. The settlement-budget sub-operation and reputation/history reporting improvements do not close the outer transaction gap. See `docs/cross-domain-transaction-audit.md`.

### CHAR-01 — Character Manager workflow verification remains incomplete

The 2026-12-27 pass fixed stale cache, Delete/Kill, role/rank hydration and office release. The backlog still records incomplete submit-path coverage for modals, family/children flows, Culture mortality and Matchmaker workflows. This is a verification gap until reproduced, not proof that those editors do not exist.

### DATA-01 — Integrity diagnostics need legacy/imported-world fixtures

The read-only integrity report already checks substantial cross-domain invariants. Remaining work is fixture coverage for legacy, partially missing and imported worlds, plus a decision on EventLog retention/archival beyond the current 5,000-entry cap.

### INTEROP-01 — Story/Currents bridge exists in both directions; real-data round-trip remains unverified

Current documentation and manager source indicate dedicated Story import and Currents export paths are implemented, including persistent external identity references. The older sections of `docs/cross-app-interoperability-plan.md` contradict its own current-status section and must be reconciled. A disposable real-data browser round trip is still required before claiming lossless or fully verified interoperability.

### UI-01 — Shared manager-shell CSS duplication remains

The backlog and CSS audit record duplicate ownership of shared shell styles. This is maintainability work, not a missing data editor.

## Explicitly visible planned feature

The dashboard in `index.html` marks **Bulk Importer** as Coming soon. Its described scope is batch character import from CSV/Excel with column mapping. It is not currently an available manager workflow. Keep this separate from the existing full-world JSON import and Story character import.

## Audit limitations

- This was a source-level audit of the current repository tree, manager entry points, domain command modules, tab renderers, modal modules and current subsystem documentation.
- It was not a complete interactive browser walk-through of every create/edit/delete form in every manager.
- Existing Node/Chromium workflow results were checked separately. On the audit date, the latest workflow for the keyed-object Patch Manager documentation commit had a passing Node job and a failing browser-storage job. The deployment job passed. The browser failure's detailed log was not available through the repository fetch interface, so it remains unresolved rather than being attributed to the Patch Manager without evidence.
- A source-level absence is reported as a confirmed gap only where the relevant write command, model field and available UI surfaces were all inspected. Candidate/decision items are labelled as such.

## Recommended implementation order

1. Add Settlement government-type and budget-allocation editors, with command-level and real-page save/reload tests.
2. Decide whether direct Settlement rank override is an intended administrative capability.
3. Design the Education multi-award pathway model before adding more degree UI.
4. Close the annual processing and Education transaction boundaries.
5. Finish Character Manager workflow verification and backdated disaster historical-state handling.
6. Complete legacy/imported-world diagnostics fixtures, EventLog retention decision, interoperability round-trip and shared-shell CSS cleanup.

## Newly identified planned role capabilities — 2026-12-29

The whole-app audit also identified two requested role-system extensions. These are approved design requirements, not existing functionality and not confirmed defects in the current implementation.

### ROLE-EMP-01 — General institution-linked employment

The current role catalogue supports base salary and character profession assignments support salary participation and overrides. Separately, Religion Manager stores a place-of-worship head-clergy reference and clergy list. Those references do not create a role assignment, employer relationship or paid employment record. Design a general institution-employment model that connects a held role to a specific employer/institution, supports wages and employment lifecycle, and can be used beyond religion. A role may optionally be associated with a religion or other organisation, while the character is assigned to an individual institution (for example, a Priest role associated with Catholicism and an assignment to St Mary's Church). Keep the religion's overall leader separate. Do not repurpose the profession institutionId, which records where the profession was learned.

### ROLE-ELIG-01 — Role-level automated matchmaking exclusion

Add a role-level **Exclude from automated matchmaking** checkbox. A character holding any role with this flag should be omitted from Matchmaker candidates and excluded from surprise matches and all other automated partner-generation paths. The restriction is active only while the character holds the role. It must not prevent user-directed romance or relationship creation in Character Manager, invalidate existing relationships, or end relationships when the role is acquired. This is an automated-eligibility policy, not a blanket relationship restriction. Keep it conceptually separate from future, independently configurable rules for automated marriage or reproduction.

Detailed scope and acceptance criteria are in [Maintenance Backlog](maintenance-backlog.md), under ROLE-EMP-01 and ROLE-ELIG-01.
