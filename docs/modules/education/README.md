# Education subsystem guide

This README is the practical guide to the Education Manager code in `js/education/`. The guide is kept centrally under `docs/modules/education/`. It explains the module boundaries, where education data lives, how the main workflows change it, and how to edit a save JSON file without breaking the relationships between records.

> **Important:** education data is not stored in one self-contained object. Institution records live in masterData.data.educationalInstitutions, while each character's education history is also stored on that character in character.education. Some operations update both sides. Editing only one side can create records that look correct in one screen and disappear or behave incorrectly elsewhere.

## Contents

- Architecture and file responsibilities
- Where the data is stored
- Institution records
- Degree programmes and curricula
- Student records and lifecycle
- Teachers, headmasters, and history
- Hollow Manager timetable imports
- How to edit save JSON safely
- Validation checklist
- Tests and troubleshooting

---

## Architecture and file responsibilities

The subsystem uses a layered design. Keep the boundaries intact when adding features: UI code should not become a second source of business rules, and read-only queries should not mutate saved data.

| File | Responsibility |
| --- | --- |
| education-constants.js | Canonical vocabularies and defaults: education levels, subjects, institution types, ownership types, reputation tiers, tuition settings, and history event types. |
| education-rules.js | Pure policy functions. Calculates learning results and checks graduation eligibility. It should not read or write application state. |
| education-state.js | Owns canonical institution records, indexes, hydration, migration, subscriptions, and synchronisation with masterData. |
| education-learning.js | Reads character subject proficiency and derives literacy/education levels. Character skill data remains owned by the Character/Role domains. |
| education-history.js | Appends and queries institution event history: enrolment, graduation, withdrawal, staffing, headmaster changes, moves, demolition, and other events. |
| education-queries.js | Read-only projections for institutions, students, alumni, withdrawn students, teachers, statistics, demand, literacy, and graduation readiness. |
| education-commands.js | Institution and student mutations, staffing, finances, tuition, ownership, lifecycle operations, and the persistence boundary. |
| education-degrees.js | Institution-owned degree programmes, year-by-year curriculum, timetable sessions, and Hollow Manager imports. |
| education-annual.js | Coordinates the annual education simulation: learning, readiness checks, settlement funding, school finances, and persistence. |
| education-ui-list.js | Shared UI list rendering for education data. |
| education-ui-state.js | Education Manager view/filter state. This is UI state, not the canonical institution/student record store. |
| modals-education.js | Institution, student, teacher, ownership, headmaster, and other education modals. Reads through Queries and writes through Commands. |

The Education Manager page and its tab controllers live outside this directory:

- EducationManager.html is the page shell and module loader.
- js/tabs/education-*.js contains the individual tab controllers.
- js/tabs/education-manager-bootstrap.js connects the page to the education subsystem.

### Dependency direction

The intended flow is:

1. Constants define the shared vocabulary.
2. Rules implement policy using those constants.
3. State owns institution records and exposes controlled reads/mutations.
4. Learning and History provide focused education-domain services.
5. Queries combine domain data into read-only projections.
6. Commands validate and perform mutations, using the owning domain for cross-domain writes.
7. Annual coordinates multiple commands into a yearly process.
8. UI lists, tabs, and modals display data and call Queries/Commands.

**Do not write directly to masterData from a tab or modal.** Do not update a character's education fields by assigning to a character object. Use the owning commands. Character education is written through CharacterCommands; institution state is written through EducationState via EducationCommands or EducationDegrees.

## Where the data is stored

The main save object contains this array:

    masterData.data.educationalInstitutions

Each entry in the array represents one institution. The institution's id is its stable key.

Character records also contain an education object:

    character.education[institutionId]

The key is the institution ID, not its name. This character-side record preserves the person's relationship with the institution even after they leave its active student roster.

The two sides have different jobs:

- **Institution-side students:** people currently on that institution's active student roster.
- **Institution-side graduates:** people who completed the institution's programme.
- **Character-side education[institutionId]:** the character's education record, including enrolment, degree progress, graduation, or withdrawal details.
- **Institution-side history:** an event ledger recording what happened and when.

A withdrawn student is removed from institution.students, but their character-side education record remains with withdrawn: true. The withdrawn-student query finds those records by scanning characters. Do not put withdrawn students back into students just to make them appear in the roster.

A deceased student is not a separate education status by itself. Death belongs to the character record (isDeceased, deathYear). The Education Manager can display a deceased person in the current, alumni, or withdrawn context according to their education history.

### Persistence

Institution mutations synchronise the canonical state to masterData.data.educationalInstitutions and mark data dirty. Commands generally finish through EducationCommands.persist(); degree writes also persist through the education persistence boundary. Some multi-domain lifecycle operations use a transaction and call saveMasterData().

When manually editing a JSON save, edit the actual save data that the application loads, not a copied object in a browser console. Make a backup first and close the app or otherwise ensure it cannot overwrite your changes while you edit.

## Institution records

An institution is an object in educationalInstitutions. A typical record has this general shape (values are illustrative):

    {
      "id": "edu_example_school",
      "name": "Example Academy",
      "type": "academy",
      "typeName": "Academy",
      "locationId": "place_town_001",
      "locationName": "Example Town",
      "students": [],
      "graduates": [],
      "teachers": [],
      "degrees": [],
      "foundedYear": 1200,
      "curriculum": [
        {
          "type": "subject",
          "id": "literacy",
          "name": "Literacy",
          "icon": "⌇",
          "baseLearnRate": 15
        }
      ],
      "taughtRoles": [],
      "isSpecialized": false,
      "specializationCategory": null,
      "reputation": 55,
      "maxStudents": 100,
      "requiredYears": 5,
      "skillGainPerYear": 11,
      "notes": "",
      "headmaster": null,
      "headmasterHistory": [],
      "history": [],
      "baseTuition": 25,
      "tuitionPerYear": 25,
      "customTuition": null,
      "tuitionHistory": [],
      "waiveTuition": false,
      "ownershipType": "public",
      "ownerId": null,
      "ownerType": null,
      "ownerName": null,
      "governmentFunding": 0,
      "governmentFundingHistory": [],
      "annualIncome": 0,
      "annualExpenses": 0,
      "netProfit": 0,
      "profitHistory": [],
      "status": "active",
      "demolishedAt": null,
      "demolishedReason": null,
      "destroyedBy": null,
      "disasterId": null,
      "demolishedRecord": null,
      "religionId": null,
      "religionName": null,
      "isReligiousSchool": false,
      "clergyHeadId": null,
      "teachesDoctrine": false,
      "hasMandatoryWorship": false
    }

This is a guide shape, not a requirement to copy every property into every old save. EducationState.migrateInstitution() supplies several missing array and flag defaults when institutions are loaded. It does not repair arbitrary invalid IDs or fully validate every nested student, teacher, degree, or history entry.

### Important institution fields

- **id:** required, unique, stable institution ID. Never reuse an ID for a different school.
- **type:** one of the institution type IDs in education-constants.js: hut_school, small_school, town_school, academy, college, university, or grand_university.
- **locationId:** ID of an existing place in the world location data. It must reference the actual place record, not its display name. The selector follows the location parent hierarchy, but the saved value is the selected leaf place ID.
- **students, graduates, teachers, degrees, curriculum, history:** arrays, even when empty.
- **ownershipType:** public, private, or religious.
- **ownerType:** optional for private institutions. When an owner is set, use character or household and make ownerId reference a real record of that kind. Ownerless private institutions are valid; their calculated profit remains on the institution rather than being transferred to a household.
- **religionId:** must reference an existing religion when supplied. Religious ownership requires a religion ID.
- **status:** normally active; demolished institutions retain historical records and use the demolition fields as well.

The UI and commands resolve names from IDs. Names such as locationName, ownerName, religionName, and typeName are descriptive snapshots. If you change a referenced ID, update its related display name too where appropriate.


### Settlement school infrastructure

When the Settlement domain is loaded, creating an educational institution also
ensures that its location has a Settlement record and that the location has the
canonical \`school\` feature. The feature is created through
\`SettlementFeatureCommands.buildFeature(locationId, 'school')\`, not by
directly editing Settlement data. It therefore appears in Settlement Manager's
Features tab and uses the ordinary construction-finance rules.

The School feature is recorded once per location and represents that location's
school infrastructure. The feature's current construction cost is 200 gold and
its annual maintenance is 5 gold. If settlement wealth can cover the cost, the
treasury pays it. If not, the normal feature command finances the shortfall
through \`totalDebt\`. Creating additional institutions at the same location
does not charge for or duplicate the same infrastructure feature.

Settlement Manager also runs an idempotent reconciliation over existing active
institutions at startup. Existing schools are therefore added to their
settlement's Features view and their construction cost is accounted for once.
If an institution is located at a place that cannot host a Settlement record,
the institution remains valid in Education; the settlement feature is skipped
because there is no eligible settlement treasury to charge.


### Tuition, rent, and household funds

- Tuition is charged when a student enrols. If the student belongs to a household and calculated tuition is greater than zero, Education calls HouseholdEconomy.trackTuitionExpense(), which immediately subtracts the amount from that household's wealth and records a tuition transaction/history entry. A failed tuition debit rolls back the enrollment. Continuing students are not automatically charged again by the annual education step in the current implementation.
- Rent is included in HouseholdEconomy's annual income/expense calculation through ResidenceSystem.getTotalRentIncome() and getTotalRentExpenses(). HouseholdEconomy.processAnnualEconomy() applies the net annual change to household wealth. Rent is therefore reflected in household funds when annual household economy processing runs.
- ResidenceSystem.recordRentPayment() records a paid rent entry in the residence's rentPayments history; it does not itself debit household wealth. Do not treat that history entry as a separate payment transaction or subtract rent again, or the household will be double-charged.
- Private-school profit is calculated annually from tuition income and school operating costs. If a character or household owner is assigned, the profit is transferred to the owner's household. If no owner is assigned, the institution's annual income, expenses, net profit, and profit history are still recorded, but no household receives a transfer.

### Ordinary institution curriculum

The institution-level curriculum is separate from degree curricula. It is used by the institution's general education/learning simulation.

A curriculum item commonly has this shape:

    {
      "type": "subject",
      "id": "biology",
      "name": "Biology",
      "icon": "⌇",
      "baseLearnRate": 8
    }

Use a subject ID that exists in SUBJECTS_BY_ID in education-constants.js, unless the code path explicitly supports another curriculum item type. Keep the ID and subject definition consistent. A degree's disciplines are not the same structure as this ordinary curriculum.

## Degree programmes and curricula

Degree programmes belong to an institution:

    institution.degrees

They are independent of the institution's ordinary curriculum. Each degree has a duration and one curriculum plan for every academic year.

Example:

    {
      "id": "edudeg_example_biology",
      "name": "Bachelor of Science in Biology",
      "qualificationLevel": "bachelors",
      "qualificationTitle": "Bachelor of Science",
      "durationYears": 3,
      "academicWeeksPerYear": 30,
      "years": [
        {
          "year": 1,
          "disciplines": [
            {
              "id": "bio101",
              "type": "subject",
              "name": "Foundations of Biology",
              "year": 1,
              "semester": "semester-1",
              "classType": "common",
              "credits": 6,
              "weeklyHours": 4,
              "yearlyHours": 120,
              "color": "mint"
            }
          ],
          "slots": [
            {
              "id": "session_bio101_mon",
              "disciplineId": "bio101",
              "day": 1,
              "start": "09:00",
              "duration": 2
            }
          ]
        },
        { "year": 2, "disciplines": [], "slots": [] },
        { "year": 3, "disciplines": [], "slots": [] }
      ],
      "createdAt": 1760000000000,
      "updatedAt": 1760000000000
    }

### Degree fields and validation rules

- **id:** unique within the institution. Keep it stable because student records refer to it.
- **name:** non-empty programme name.
- **qualificationLevel:** text describing the award level, e.g. bachelors, masters, or another project-defined level.
- **qualificationTitle:** title awarded on graduation, e.g. Bachelor of Science.
- **durationYears:** whole number from 1 to 20.
- **academicWeeksPerYear:** either null or a whole number from 1 to 52.
- **years:** one plan per degree year, from 1 through durationYears. Each plan has year, disciplines, and slots.
- **disciplines[].id:** unique within that academic year. Every timetable slot must point to a discipline ID in the same year.
- **disciplines[].type:** normally subject.
- **disciplines[].name:** required and non-empty.
- **disciplines[].year:** must match the year plan containing the discipline.
- **disciplines[].semester:** full-year, semester-1, or semester-2.
- **disciplines[].classType:** common or optional. Only common classes count towards the required-credit total.
- **credits, weeklyHours, yearlyHours:** non-negative numbers. yearlyHours may be null; when academic weeks are configured, it can be derived from weekly hours.
- **color:** one of lilac, blue, mint, peach, rose, or yellow.
- **slots[].day:** integer 1 through 7.
- **slots[].start:** 24-hour time string, on a 30-minute boundary, from 07:00 through 22:30.
- **slots[].duration:** 0.5 through 12 hours in half-hour increments; the session must finish by 23:00.
- Timetable sessions cannot overlap on the same day when their semesters overlap. A full-year class overlaps either semester.

The degree normaliser fills missing year plans and some optional values when a degree is created or edited through EducationDegrees. Do not rely on that normaliser to repair a manually edited save on load. Manually edited JSON must already satisfy the structure and constraints above.

### Credits and graduation

For degree students, the active student record tracks degreeId, degreeName, degreeYear, degreeEntryYear, degreeStartYear, earnedCredits, requiredCredits, completedDisciplineIds, qualificationLevel, and qualificationTitle.

The current graduation rule requires both:

1. The declared degreeYear to be the programme's final year (equal to durationYears).
2. The student to have earned at least the required credits.

The required-credit total is calculated from non-optional disciplines from the student's degreeEntryYear through the end of the degree. Do not use the calendar enrolment year as degreeEntryYear.

**Mandatory multi-award pathways:** the current degree record models one qualification title/level for a degree programme. It does not yet model a sequence of separately awarded mandatory Bachelor and Master qualifications inside one programme. Do not invent a stages or qualifications array in a save and expect the application to use it. Until that feature is implemented, represent the programme as one continuous degree with its final award, or keep separate programmes only if the student genuinely exits one and enrols in another.

## Student records and lifecycle

A current student is stored in institution.students. A graduate is stored in institution.graduates. The character-side education record is stored under the institution ID in character.education.

### Current student example

The institution-side roster entry is approximately:

    {
      "studentId": "char_example_student",
      "studentName": "Example Student",
      "enrollmentYear": 1500,
      "progress": {},
      "graduated": false,
      "graduationYear": null,
      "attendance": 100,
      "notes": "",
      "tuitionPaid": 0,
      "tuitionYear": 1500,
      "tuitionWaived": true,
      "degreeId": "edudeg_example_biology",
      "degreeName": "Bachelor of Science in Biology",
      "degreeYear": 1,
      "degreeEntryYear": 1,
      "degreeStartYear": 1500,
      "earnedCredits": 0,
      "requiredCredits": 30,
      "completedDisciplineIds": [],
      "qualificationLevel": "bachelors",
      "qualificationTitle": "Bachelor of Science"
    }

The character-side record is keyed by institution ID:

    {
      "education": {
        "edu_example_school": {
          "institutionName": "Example Academy",
          "institutionType": "academy",
          "enrolledYear": 1500,
          "graduated": false,
          "graduationYear": null,
          "grantedRole": null,
          "withdrawn": false,
          "withdrawnReason": "",
          "withdrawnYear": null,
          "degreeId": "edudeg_example_biology",
          "degreeName": "Bachelor of Science in Biology",
          "degreeYear": 1,
          "degreeEntryYear": 1,
          "degreeStartYear": 1500,
          "earnedCredits": 0,
          "requiredCredits": 30,
          "qualificationLevel": "bachelors",
          "qualificationTitle": "Bachelor of Science",
          "qualificationAwarded": null
        }
      }
    }

The examples are illustrative. Keep the character's actual ID and the institution's actual ID. The institution-side student record and character-side record should agree on enrolment year, degree ID/name/year, entry year, credits, and qualification details.

### Graduation

Graduation moves the student from institution.students to institution.graduates, writes the character-side education record as graduated, and appends a student_graduated history event. The graduate entry retains the student's education/qualification details and graduation year.

For degree programmes, the final-year and credit checks happen before graduation side effects. Do not set only graduated: true manually. If repairing a historical record, update the institution roster, character education entry, and history coherently.

### Withdrawal

Withdrawal removes the student from institution.students and updates the character-side record:

    {
      "withdrawn": true,
      "withdrawnReason": "Moved away",
      "withdrawnYear": 1502
    }

It also appends a student_withdrew event to the institution's history. The withdrawn person must not remain in the active students array. The character education entry is what allows the Education Manager to reconstruct withdrawn students for historical viewing.

### Deceased students

Death is recorded on the character itself, not by changing the education status. Keep the education history as it was: a deceased graduate remains an alumnus; a deceased withdrawn student remains withdrawn; a deceased person who died while enrolled remains part of the current-student history. The Education Manager's deceased filter is a cross-cutting view over those statuses.

Do not mark someone as graduated just because they died. Do not delete their education record when their character dies.

## Teachers, headmasters, and history

Teacher assignments live in institution.teachers. Each teacher reference must point to a real character ID. Hiring and departure are also recorded in institution history.

The current headmaster appointment is held in institution.headmaster; past appointments/endings are recorded in headmasterHistory and the institution event ledger. Use Commands/UI to change headmasters so the current appointment and historical record remain consistent.

### Institution history event shape

Each event in institution.history has this structure:

    {
      "id": "eduevt_example",
      "type": "student_enrolled",
      "year": 1500,
      "entityId": "char_example_student",
      "entityName": "Example Student",
      "details": "Enrolled",
      "reason": "",
      "previousValue": null,
      "newValue": null,
      "metadata": null,
      "timestamp": 1760000000000
    }

The type must be one of the values in HISTORY_EVENT_TYPES in education-constants.js:

- teacher_hired
- teacher_departed
- student_enrolled
- student_graduated
- student_withdrew
- student_became_literate
- headmaster_appointed
- headmaster_ended
- institution_renamed
- institution_moved
- institution_demolished
- institution_rebuilt
- reputation_changed

Event IDs should be unique, non-empty strings. Use the application's ID generator when creating new records through code. For a manual repair, use a unique string that does not collide with another event ID.

## Hollow Manager timetable imports

Degree programmes can import a Discipline Timetable JSON export from Hollow Manager.

- A timetable export uses app: "discipline-timetable".
- A degree export can contain one degree plan; an all-data export can contain several plans and asks which plan to import.
- The import matches class IDs, adds or updates the corresponding disciplines, and appends the exported weekly sessions to their academic years.
- Imported sessions must reference a discipline that exists in the imported plan and must pass the day/time/duration and overlap checks.
- If an imported discipline has no explicit degree year, the importer uses the timetable scope year where available, otherwise Year 1.
- The degree's duration can extend to include imported discipline years, up to the 20-year limit.

The Hollow Manager export is an import format, not a replacement for the complete institution JSON. Import it through the degree's Import timetable action rather than replacing institution.degrees with the Hollow export object.

## How to edit save JSON safely

Direct JSON editing is useful for repairing historical data or making bulk changes, but it bypasses command validation and cross-domain transactions. Treat it as a database migration, not as casual text editing.

### Recommended procedure

1. **Make a separate backup** of the complete save file. Do not rely on undo history.
2. Close the application and any other tab/window using the same save. Otherwise an open session may save its older in-memory copy over your changes.
3. Open the correct save JSON in an editor that preserves UTF-8 and does not silently reformat or truncate large files.
4. Find data.educationalInstitutions. Confirm you are editing the save currently used by the application.
5. Find the institution by its exact id, not only by its name. Check for duplicate IDs before adding a new institution.
6. If editing a student, find the character by id in the character collection and inspect character.education[institutionId] as well as the institution's students or graduates array.
7. Make the smallest possible change. Preserve unrelated properties and history entries.
8. Save the file, then parse/validate it before reopening the app.
9. Reopen the app and check the institution, student roster, character education history, degree, and relevant history events.
10. Keep the backup until the repaired data has been loaded and saved successfully.

### Editing an existing student

For an enrolled degree student, update both:
- the matching object in institution.students;
- character.education[institutionId].

At minimum, keep these values consistent on both sides:

- degreeId
- degreeName
- degreeYear
- degreeEntryYear
- degreeStartYear
- earnedCredits
- requiredCredits
- qualificationLevel
- qualificationTitle

Also keep enrollmentYear on the institution roster consistent with enrolledYear on the character education record.

If you change degreeId, make sure it refers to a degree in that same institution's degrees array. Recalculate requiredCredits from all non-optional disciplines from degreeEntryYear through durationYears. Do not set the student's current degreeYear from the calendar year. They are different concepts.

### Repairing a withdrawal

A valid withdrawn record normally has:

- no matching entry in institution.students;
- no matching entry in institution.graduates, unless the person graduated instead;
- a character-side education[institutionId] object with withdrawn: true;
- withdrawnYear on or after enrolledYear;
- a student_withdrew event in the institution's history.

If a student was accidentally removed from the roster without a character-side withdrawal record, restore the character record first. Do not create a second student entry to compensate for a missing character education record.

### Repairing graduation

A valid graduate normally has:

- an entry in institution.graduates;
- no active entry in institution.students;
- a character-side education record with graduated: true;
- a graduationYear on or after the enrolment year;
- a student_graduated event in institution history.

For a degree graduate, also verify the final declared degree year and required credits. A manual flag flip does not run the graduation checks or role-granting workflow.

### Adding a new institution manually

Prefer the UI because it generates IDs and validates the location, institution type, any optional private owner, religion, and related references. If you must add one manually:

- copy the complete shape of a similar institution from the same save;
- generate a new unique institution ID;
- use a valid institution type ID;
- set locationId to an existing place ID;
- set all collection properties to arrays;
- set ownership to a supported value; a private owner is optional, but if supplied its ID and type must resolve; religious ownership requires a valid religion ID;
- use a unique ID for every nested degree, student, teacher, and history event;
- keep the institution's locationName and other display snapshots accurate.

Do not copy an institution and leave its original ID in place. Duplicate institution IDs cause hydration to reject the data.

### What migration does and does not do

On load, EducationState.migrateInstitution():

- rejects records that are not objects or have no id;
- supplies empty arrays for missing institution collections such as students, graduates, teachers, degrees, curriculum, and history;
- repairs invalid headmaster and demolishedRecord containers to null;
- supplies defaults for status and ownership;
- derives missing religious-school and specialization flags.

It does **not**:

- generate a missing institution ID;
- resolve broken location, character, religion, household, or role references;
- deduplicate two institutions with the same ID during normal hydration (duplicate IDs are an error);
- fully validate degree year plans, timetable conflicts, student-credit consistency, or history event references;
- synchronise manually changed institution-side student fields with character-side education records.

The degree normaliser runs when degrees are created or updated through the degree module. A raw JSON edit bypasses that normalisation until an application operation explicitly normalises the degree.

## Validation checklist

Before committing a manually edited save, check all of the following:

### Whole save
- [ ] The file parses as strict JSON. No comments, trailing commas, undefined, NaN, or single-quoted strings.
- [ ] The top-level save structure is unchanged apart from the intended edit.
- [ ] All IDs are unique in their own collection and all foreign-key references resolve.

### Institutions
- [ ] data.educationalInstitutions is an array.
- [ ] Every institution is an object with a non-empty unique id and name.
- [ ] Institution type and ownership values are valid.
- [ ] locationId references an existing place.
- [ ] Every collection field is an array.
- [ ] If a private owner is supplied, its ownerId and ownerType resolve to a real character or household. A private institution may have no owner. Religious ownership still requires a valid religion ID.

### Degrees
- [ ] Degree IDs are unique within the institution.
- [ ] durationYears is an integer from 1 to 20.
- [ ] There is exactly one year plan for each year from 1 to durationYears.
- [ ] Every discipline has a non-empty name and a unique ID within its year.
- [ ] Discipline semester and class type use supported values.
- [ ] Credits and hours are finite, non-negative numbers.
- [ ] Every timetable slot points to a discipline in that same year.
- [ ] Slot day, start time, duration, and overlap rules are valid.

### Students and history
- [ ] Every student/graduate studentId references a character.
- [ ] A student is not simultaneously active, graduated, and withdrawn at the same institution.
- [ ] Character education is keyed by the exact institution ID.
- [ ] Institution-side and character-side enrolment/degree fields agree.
- [ ] Graduation and withdrawal years are whole calendar years in valid chronological order.
- [ ] A withdrawn person has withdrawn: true on their character education entry and is not in the active roster.
- [ ] History event types are in HISTORY_EVENT_TYPES; event IDs are unique.

### Quick JSON syntax check

If you have Node.js available, run this against the edited file:

    node -e "const fs=require('fs'); JSON.parse(fs.readFileSync(process.argv[1],'utf8')); console.log('Valid JSON');" path/to/save.json

This checks syntax only. It does not validate IDs, degree rules, or cross-record consistency.

## Tests and troubleshooting

The repository's regression tests are run with:

    npm test

Browser-storage regression tests are run with:

    npm run test:browser

Relevant education tests include files matching tests/education-*.test.js, plus education-related tests in other suites.

Common problems:

| Symptom | Likely cause |
| --- | --- |
| Institution disappears after reload | Missing/duplicate institution ID, invalid top-level array, or save was edited in a file the app does not load. |
| School has no location or location filter misses it | locationId does not match a real place ID. The displayed location name is not a substitute. |
| Student appears in one view but not another | Institution roster and character-side education record disagree, or the student is in the wrong lifecycle array. |
| Withdrawn student is missing | Character has no education[institutionId] record with withdrawn: true, or the institution ID key is wrong. |
| Degree cannot be found for a student | Student degreeId does not match an ID in that institution's degrees array. |
| Graduation is rejected | Student is not in the final declared degree year, has insufficient required credits, or has invalid degree-year data. |
| Timetable import fails | Missing discipline references, invalid day/time/duration, overlapping sessions, or malformed Hollow Manager export. |
| Changes vanish after reopening | An older open session overwrote the edited file, or the wrong save was edited. |

---

## Source of truth

When in doubt, inspect the implementation rather than guessing at a JSON field:

- Institution shape and migration: education-state.js
- Allowed values and event types: education-constants.js
- Degree and timetable validation: education-degrees.js
- Graduation rules: education-rules.js and education-commands.js
- Student lifecycle and cross-domain writes: education-commands.js and js/character/character-commands.js
- Read-only student/history projections: education-queries.js and education-history.js

The older education-doc.txt is a historical deep-dive and contains legacy path references. Use this README and the current source files as the operational reference for the present js/education/ layout.

## Annual tuition accounting

Enrolment-year tuition is charged by `EducationCommands.enrollStudent`. Continuing students are charged once for each later academic year by `EducationAnnual.processAnnualEducation(year)`. Annual tuition is processed after learning/withdrawal handling and before auto-graduation, so a student who graduates that year is charged for the final year, while a student already graduated is not charged again.

Each active student roster record may contain `tuitionPayments[]` entries with `year`, `amount`, `householdId`, `status`, and `paidAt`. The household tuition transaction ledger also records institution, student, amount, and year. The household transaction is idempotent for a given institution/student/year, so rerunning the annual education pipeline does not debit the same tuition twice. Tuition is debited immediately through `HouseholdEconomy.trackTuitionExpense`; `tuitionExpensesHistory` is an audit ledger and must not be added again to annual expenses.

Public-school tuition and institution/student waivers remain free. If a student has no financial household, the annual pipeline reports the tuition as unpaid and does not invent a payer. If a payment fails, the student remains enrolled and the result includes a tuition error; the system does not silently withdraw the student. Review `tuitionPayments` and the household's tuition transaction history when repairing payment records manually.


## Education Manager location and school tree

The Education Manager sidebar is a location hierarchy with institutions nested under the place recorded in each institution's `locationId`. It is not a separate flat school list.

- By default, the tree shows only places that contain an institution or are ancestors of a place that contains one.
- **Show all places** reveals the full location hierarchy, including places without schools. This is useful when creating an institution and choosing its location.
- The search field matches place names and institution names/descriptions/types. Matching schools remain nested under their real location, with their ancestor path visible.
- Selecting a place scopes the Overview summary, Institutions, Students, Finances, and History tabs to that place and all descendant places. Selecting a school opens its existing institution details view.
- Schools remain stored as normal educational institution records. The tree is a presentation of the existing `locationId` relationship; it does not duplicate or move institution data.

When editing institution JSON manually, keep `locationId` set to the ID of an existing place. `locationName` is display metadata; the location ID is the relationship used to place the school in the tree.


## Education Manager styling

The page-specific stylesheet is `css/education-manager.css`, linked after
`css/common.css`. It owns the Education Manager layout, tab content, school
location tree, education cards, forms and responsive content layouts.
`css/manager-shell.css` is loaded after it in the document head and owns the
shared responsive topbar and tab rail. The page no longer uses inline style
blocks or a second manager-shell override block.

The seven Education tab modules render markup and behaviour only. Their
component styles remain in `education-manager.css`; none of the modules
injects a stylesheet. Keep new visual rules in the page stylesheet and use
theme tokens for colours, borders, radii and shadows.
