/**
 * STILL WATERS - EDUCATION ANNUAL
 * js/systems/education/education-annual.js
 *
 * Annual processing orchestrator. Owns sequence, not domain mutations.
 * Each domain command owns its durable stage; the orchestrator reports
 * committed and failed work without pretending the entire year is atomic.
 * Returns structured results. No toasts.
 *
 * Pipeline order:
 *   1. Learning advancement and readiness evaluation (per student)
 *   2. Continuing tuition collection (after withdrawals, before graduation)
 *   3. Optional auto-graduation (one EDU-01 transaction per student)
 *   4. Settlement education budget allocation (one transaction per settlement)
 *   5. School finances (domain-owned public funding/private profit commits)
 *   6. Final flush for remaining successful annual writes
 *
 * RESULT SHAPE
 *
 *   The result envelope exposes TWO orthogonal fields for "did the
 *   pipeline succeed":
 *
 *     success: boolean
 *         True iff the pipeline ran to completion with no fatal errors.
 *         Fatal errors are: persistence failure, per-student learning
 *         failure due to invalid configuration. Non-fatal errors
 *         (individual graduation failures, individual settlement
 *         allocations, individual finance failures) do not flip
 *         success to false; they are recorded in errors[] with a
 *         `scope` tag and, where relevant, in dedicated per-step
 *         arrays.
 *
 *     status: string
 *         One of 'completed', 'completed_with_errors', 'partial',
 *         'failed'. Kept for backward compatibility with prior callers.
 *         New code should prefer `success` (see above) plus the
 *         individual step result fields.
 *
 *   This matches character-lifecycle.js::advanceMortality, which
 *   returns { success, ... } and records per-item failures in
 *   dedicated arrays (deaths, skipped, settlementFailures) rather than
 *   folding them into a single status string.
 *
 * PROCESSED STUDENT COUNT
 *
 *   processedStudentCount counts every student the pipeline touched:
 *
 *     - a student with a skill gain,
 *     - a student evaluated for graduation readiness (i.e. the
 *       pipeline ran _advanceStudentYear for them and it did not
 *       error out),
 *     - a student withdrawn by the pipeline (deceased / missing
 *       record),
 *     - a student graduated by the autoGraduate branch.
 *
 *   Prior revisions counted only the first, third, and fourth
 *   categories; the "evaluated" category was left out, so the header's
 *   claim (which always said "any student evaluated for graduation
 *   readiness") did not match the code. This revision aligns the count
 *   with the header. See processedStudentCount BEHAVIOUR CHANGE in
 *   REFACTOR HISTORY.
 *
 * STAGE NAMES
 *
 *   The pipeline records stage-of-progress per student based on the
 *   canonical SkillUtils taxonomy (untrained, novice, apprentice,
 *   journeyman, expert, master). No local stage definitions. If a
 *   downstream consumer displays "Master" they are reading SkillUtils'
 *   Master (91+), not some other authority's Master (76+).
 *
 * SUBJECT PROGRESS READS
 *
 *   The pipeline reads student subjectProgress through
 *   EducationLearning (getProficiency / getCharacterProficiencies),
 *   NOT through the getCharacterById projection. Under the documented
 *   load order, getCharacterById resolves to the projection; whether
 *   the projection includes subjectProgress is not documented by
 *   character-queries.js, and if it does not, every student looks
 *   unready for graduation and every literacy tier reads as Untrained.
 *
 *   EducationLearning routes reads through CharacterCommands
 *   (getSubjectProgress / getSubjectProgressAll), matching the fix
 *   applied to education-learning.js in the same refactor pass. See
 *   READS THROUGH CHARACTERCOMMANDS in that module's header.
 *
 * BUDGET STEP COMPLEXITY
 *
 *   _stepBudgetAllocation iterates getPlaces() and, for each place
 *   with a positive education budget, calls
 *   EducationCommands.receiveSettlementBudget. That command internally
 *   iterates the place's institutions. Total cost is
 *   O(places + places × institutionsPerPlace) per annual run.
 *
 *   The annual pipeline is expected to be a once-per-year operation,
 *   and the number of places is bounded by the world's geography. The
 *   cost is inherent to "distribute education budgets across every
 *   settlement." If it ever becomes a problem, the fix is a
 *   SettlementCommands.distributeEducationBudgets(year) batch command
 *   that iterates once instead of once per place; that is not a change
 *   to this module.
 *
 *   processAnnualInstitution skips the budget step entirely — budget
 *   allocation is a settlement-level concern, not a per-institution
 *   one. See processAnnualInstitution.
 *
 * WITHDRAWAL COST
 *
 *   When _advanceStudentYear reports student_deceased or
 *   student_not_found, the pipeline calls withdrawStudent
 *   synchronously per student. A single annual run can therefore
 *   trigger many withdrawStudent calls (one per deceased/missing
 *   student). That is deliberate — each withdrawal writes a
 *   character-side history entry, and batching would require a
 *   withdrawStudents(ids) command that does not currently exist.
 *
 *   The number of deceased/missing students per year is expected to
 *   be small relative to the total student population. If a large
 *   mortality event ever makes this a hotspot, the fix is a batch
 *   withdrawal command; that is not a change to this module.
 *
 * PERSISTENCE AND DURABLE STAGES
 *
 *   The annual workflow is not one giant in-memory batch. Each operation
 *   that crosses a domain boundary owns an explicit durable stage:
 *
 *     - Student learning: one CrossDomainTransaction per student, with
 *       CharacterState and EducationState snapshots and one Education
 *       persistence call when persist is enabled.
 *     - Tuition: one transaction per payment, covering the household
 *       debit, tuition expense ledger and institution payment record.
 *       Household notifications are staged until commit.
 *     - Auto-graduation: one EDU-01 transaction per student, with its
 *       own persistence boundary when enabled.
 *     - Settlement budget allocation: one transaction per settlement,
 *       covering all institutions at that location and one persistence.
 *     - School finances: existing Settlement and Household commands own
 *       their individual durable commits and compensation behaviour.
 *     - The final Education persist flushes remaining annual writes,
 *       including successful withdrawals and any stage intentionally
 *       configured not to persist immediately.
 *
 *   A failure in a durable stage is reported against that stage. Earlier
 *   committed stages remain committed; the pipeline never reports the
 *   whole year as rolled back when only a later stage failed. A false
 *   final persist is reported as scope 'persist'. This is a staged
 *   completion contract, not global rollback across every domain.
 *
 * AUTO-GRADUATION
 *
 *   When options.autoGraduate is true, the pipeline graduates students
 *   who are marked ready AND whose institution teaches exactly one
 *   role. Multi-role institutions are skipped: the graduation-granting
 *   command requires the caller to choose which role to grant, and a
 *   modal (openGraduateStudentModal) surfaces that choice. The annual
 *   pipeline cannot choose on the user's behalf, so it defers.
 *
 * DEPENDENCIES (required, no fallbacks):
 *   - EducationCommands, EducationQueries, EducationState, EducationRules
 *   - EducationLearning      (getProficiency, getCharacterProficiencies)
 *   - SkillUtils
 *   - getCharacterById, getCurrentYear, getPlaces
 *   - SettlementState        (required; the budget step is meaningless
 *                             without it)
 *
 * =============================================================================
 * REFACTOR HISTORY:
 *   Current revision:
 *     - _advanceStudentYear now reads subjectProgress via
 *       EducationLearning.getCharacterProficiencies and
 *       EducationLearning.getProficiency (for literacy), NOT via the
 *       getCharacterById projection. Prior revisions read
 *       student.subjectProgress directly, which was subject to the
 *       projection-field hazard the education-learning.js patch
 *       closes: if the projection strips subjectProgress, every
 *       student looks unready and every literacy tier reads as
 *       Untrained. See SUBJECT PROGRESS READS in the header.
 *     - processedStudentCount now includes students who were
 *       EVALUATED but did not gain skill or become ready. Prior
 *       revisions claimed this in the header but did not include it
 *       in _uniqueTouchedStudents, so the returned number was lower
 *       than the header promised. This is a BEHAVIOUR CHANGE to the
 *       returned number; see processedStudentCount BEHAVIOUR CHANGE
 *       below.
 *     - _evaluatedStudentIds set added to the results envelope so
 *       both _stepLearningAndReadiness and processAnnualInstitution
 *       can record the "evaluated" category consistently.
 *     - Header SUBJECT PROGRESS READS, BUDGET STEP COMPLEXITY,
 *       WITHDRAWAL COST, and AUTO-GRADUATION sections added.
 *
 *   processedStudentCount BEHAVIOUR CHANGE
 *
 *     Callers that read processedStudentCount will observe a higher
 *     number than before. The increase equals the number of students
 *     the pipeline evaluated (ran _advanceStudentYear for) who did
 *     not gain skill and were not ready for graduation. For a mature
 *     cohort with a stable skill distribution, most evaluated
 *     students DO gain skill and DO become ready, so the change is
 *     small. For a cohort where most students are at the skill cap or
 *     mid-curriculum, the change can be substantial.
 *
 *     No other field on the result envelope changes shape or meaning.
 *     Tests that asserted a specific processedStudentCount value will
 *     need updating; tests that asserted "at least N" or "the same as
 *     skillGains.length + withdrawals.length + graduations.length"
 *     will need their expectations updated to include the evaluated
 *     count.
 *
 *   Other changes:
 *     - No behavioural change to budget allocation, finances, or
 *       persistence.
 * =============================================================================
 */

(function() {
    'use strict';

    // =========================================================================
    // 1. DEPENDENCIES
    // =========================================================================

    function _commands() {
        if (typeof window.EducationCommands === 'undefined') {
            throw new Error('education-annual.js requires EducationCommands');
        }
        return window.EducationCommands;
    }

    function _queries() {
        if (typeof window.EducationQueries === 'undefined') {
            throw new Error('education-annual.js requires EducationQueries');
        }
        return window.EducationQueries;
    }

    function _state() {
        if (typeof window.EducationState === 'undefined') {
            throw new Error('education-annual.js requires EducationState');
        }
        return window.EducationState;
    }

    function _ensureEducationStateHydrated() {
        var state = _state();
        if (typeof state.isHydrated === 'function' && state.isHydrated()) {
            return state;
        }
        if (typeof state.hydrateFromMasterData !== 'function') {
            throw new Error('EducationState cannot hydrate from masterData.');
        }
        var master = window.masterData && window.masterData.data;
        if (!master) {
            throw new Error('Education annual processing requires loaded masterData.');
        }
        var institutions = Array.isArray(master.educationalInstitutions)
            ? master.educationalInstitutions : [];
        state.hydrateFromMasterData(institutions, { syncToMasterData: false });
        if (typeof state.isHydrated === 'function' && !state.isHydrated()) {
            throw new Error('EducationState hydration did not complete.');
        }
        return state;
    }

    function _rules() {
        if (typeof window.EducationRules === 'undefined') {
            throw new Error('education-annual.js requires EducationRules');
        }
        return window.EducationRules;
    }

    function _learning() {
        if (typeof window.EducationLearning === 'undefined') {
            throw new Error('education-annual.js requires EducationLearning');
        }
        return window.EducationLearning;
    }

    function _skillUtils() {
        if (typeof window.SkillUtils === 'undefined') {
            throw new Error('education-annual.js requires SkillUtils');
        }
        return window.SkillUtils;
    }

    function _getCharacterById(id) {
        if (typeof window.getCharacterById !== 'function') {
            throw new Error('education-annual.js requires getCharacterById');
        }
        return window.getCharacterById(id);
    }

    // Resolve the student's life state in the year being processed. A later
    // death must not turn an earlier living student into a withdrawal. When a
    // historical projection disagrees with current life state, cumulative
    // academic state cannot be safely rewritten by this annual processor.
    function _getStudentLifeAtYear(studentId, year) {
        var current = _getCharacterById(studentId);
        if (!current) return { success: false, reason: 'student_not_found' };
        var worldYear = _getCurrentYear();
        if (Number(year) === Number(worldYear)) {
            return {
                success: true,
                isDeceased: current.isDeceased === true,
                deathYear: current.deathYear
            };
        }
        var queries = window.CharacterQueries;
        if (!queries || typeof queries.getCharacterAtYear !== 'function') {
            return { success: false, reason: 'historical_life_state_unavailable' };
        }
        var projected = queries.getCharacterAtYear(studentId, year);
        if (!projected) return { success: false, reason: 'historical_student_unavailable' };
        if ((projected.isDeceased === true) !== (current.isDeceased === true)) {
            return { success: false, reason: 'historical_progression_not_supported' };
        }
        return {
            success: true,
            isDeceased: projected.isDeceased === true,
            deathYear: projected.deathYear
        };
    }

    function _cloneJson(value) {
        if (value == null) return value;
        try { return JSON.parse(JSON.stringify(value)); }
        catch (e) { return null; }
    }

    function _getCurrentYear() {
        if (typeof window.getCurrentYear !== 'function') {
            throw new Error('education-annual.js requires getCurrentYear');
        }
        return window.getCurrentYear();
    }

    function _getPlaces() {
        if (typeof window.getPlaces !== 'function') {
            throw new Error('education-annual.js requires getPlaces');
        }
        return window.getPlaces();
    }

    function _getSettlementState() {
        if (typeof window.SettlementState === 'undefined') {
            throw new Error('education-annual.js requires SettlementState');
        }
        if (typeof window.SettlementState.getEducationBudget !== 'function') {
            throw new Error(
                'education-annual.js requires SettlementState.getEducationBudget'
            );
        }
        return window.SettlementState;
    }

    // =========================================================================
    // 2. PER-STUDENT ANNUAL ADVANCE
    // =========================================================================

    /**
     * Advance a single student one year of learning, and evaluate readiness.
     * Does not graduate. Returns a structured result for aggregation.
     *
     * The stage field on the result uses SkillUtils.getTier, so it is
     * guaranteed to agree with every other tier label in the application.
     *
     * Reads subjectProgress via EducationLearning (canonical, routes through
     * CharacterCommands). See SUBJECT PROGRESS READS in the header.
     *
     * @returns {{
     *   studentId: string,
     *   skillGains: Array<Object>,
     *   readyForGraduation: boolean,
     *   readyDetails: Object|null,
     *   stage: { id, name }|null,
     *   evaluated: boolean,
     *   error: string|null
     * }}
     */
    function _advanceStudentYearWithinTransaction(studentRecord, institution, currentYear) {
        var result = {
            studentId: studentRecord.studentId,
            skillGains: [],
            readyForGraduation: false,
            readyDetails: null,
            stage: null,
            evaluated: false,
            error: null
        };

        var yearsEnrolled = currentYear - studentRecord.enrollmentYear;
        if (yearsEnrolled < 1) return result;

        // Year-keyed outcomes are the durable idempotency record. The legacy
        // high-water mark remains a compatibility boundary for old saves that
        // predate progressionHistory; it is not treated as a historical snapshot.
        var progressionHistory = Array.isArray(studentRecord.progressionHistory)
            ? studentRecord.progressionHistory : [];
        var recordedYear = progressionHistory.some(function (entry) {
            return entry && Number(entry.year) === Number(currentYear) &&
                entry.status === 'completed';
        });
        if (recordedYear) return result;
        if (typeof studentRecord.lastAnnualProcessedYear === 'number' &&
            studentRecord.lastAnnualProcessedYear >= currentYear) {
            if (studentRecord.lastAnnualProcessedYear > currentYear) {
                result.error = 'historical_progression_not_supported: student progression is already recorded through a later year (' +
                    studentRecord.lastAnnualProcessedYear + '); this stage cannot safely reconstruct an earlier outcome.';
            }
            return result;
        }

        // Academic progression mutates cumulative skill and qualification
        // state. Until source-keyed replacement exists, only the live world
        // year may be advanced. A historical projection can explain life
        // status, but it cannot safely author today's canonical progression.
        if (Number(currentYear) !== Number(_getCurrentYear())) {
            result.error = 'historical_progression_not_supported: annual learning can only mutate the current world year until progression outcomes are reversible.';
            return result;
        }

        var lifeAtYear = _getStudentLifeAtYear(studentRecord.studentId, currentYear);
        if (!lifeAtYear.success) {
            result.error = lifeAtYear.reason;
            return result;
        }
        var student = _getCharacterById(studentRecord.studentId);
        if (!student) {
            result.error = 'student_not_found';
            return result;
        }
        if (lifeAtYear.isDeceased) {
            result.error = 'student_deceased';
            result.deathYear = lifeAtYear.deathYear;
            return result;
        }

        var skillGainPerYear = institution.skillGainPerYear;
        if (typeof skillGainPerYear !== 'number' ||
            !isFinite(skillGainPerYear) ||
            skillGainPerYear < 0) {
            result.error = 'invalid_skill_gain_configuration';
            return result;
        }

        // Mark as evaluated BEFORE the per-curriculum loop so that a
        // student who gains no skill and is not ready still counts.
        result.evaluated = true;

        var degree = null;
        if (studentRecord.degreeId && Array.isArray(institution.degrees)) {
            degree = institution.degrees.filter(function (item) {
                return item.id === studentRecord.degreeId;
            })[0] || null;
        }
        var degreeYear = null;
        var curriculum = institution.curriculum || [];
        var graduationCurriculum = curriculum;
        var requiredYears = institution.requiredYears;
        if (degree) {
            degreeYear = Math.min(degree.durationYears,
                Number(studentRecord.degreeEntryYear || 1) + Math.max(0, currentYear - studentRecord.enrollmentYear - 1));
            var yearPlan = (degree.years || []).filter(function (item) {
                return item.year === degreeYear;
            })[0];
            curriculum = yearPlan && Array.isArray(yearPlan.disciplines)
                ? yearPlan.disciplines : [];
            graduationCurriculum = [];
            (degree.years || []).forEach(function (item) {
                if (item && Array.isArray(item.disciplines)) {
                    graduationCurriculum = graduationCurriculum.concat(item.disciplines);
                }
            });
            requiredYears = degree.durationYears - Number(studentRecord.degreeEntryYear || 1) + 1;
        }
        var inputProficiencies = _learning().getCharacterProficiencies(student.id);
        var inputLiteracy = _learning().getProficiency(
            student.id, { id: 'literacy', type: 'subject' }
        );
        var inputSnapshot = {
            schemaVersion: 1,
            year: currentYear,
            yearsEnrolled: yearsEnrolled,
            student: {
                id: student.id,
                birthYear: student.birthYear == null ? null : student.birthYear,
                education: _cloneJson(student.education),
                subjectProgress: _cloneJson(student.subjectProgress),
                traits: _cloneJson(student.traits),
                roleSkills: _cloneJson(student.roleSkills)
            },
            studentRecord: {
                enrollmentYear: studentRecord.enrollmentYear,
                degreeId: studentRecord.degreeId || null,
                degreeEntryYear: studentRecord.degreeEntryYear || null,
                earnedCredits: Number(studentRecord.earnedCredits || 0),
                lastAnnualProcessedYear: studentRecord.lastAnnualProcessedYear == null ? null : studentRecord.lastAnnualProcessedYear,
                graduated: studentRecord.graduated === true,
                withdrawn: studentRecord.withdrawn === true,
                priorProgressionYears: progressionHistory.map(function (entry) {
                    return { year: entry && entry.year, status: entry && entry.status };
                }),
                completedDisciplineIds: _cloneJson(studentRecord.completedDisciplineIds || []),
                qualificationAwards: _cloneJson(studentRecord.qualificationAwards || [])
            },
            lifeAtYear: _cloneJson(lifeAtYear),
            institution: {
                id: institution.id,
                skillGainPerYear: skillGainPerYear,
                requiredYears: institution.requiredYears,
                curriculum: _cloneJson(institution.curriculum || []),
                degrees: _cloneJson(institution.degrees || []),
                taughtRoles: _cloneJson(institution.taughtRoles || [])
            },
            selectedDegree: _cloneJson(degree),
            degreeYear: degreeYear,
            curriculumForYear: _cloneJson(curriculum),
            graduationCurriculum: _cloneJson(graduationCurriculum),
            requiredYearsForProgression: requiredYears,
            proficienciesBefore: _cloneJson(inputProficiencies),
            literacyBefore: _cloneJson(inputLiteracy)
        };

        for (var k = 0; k < curriculum.length; k++) {
            var item = curriculum[k];
            var advance = _commands().advanceLearning(student.id, item, skillGainPerYear, {
                year: currentYear
            });
            if (!advance || advance.success !== true || advance.roleSkillError) {
                result.error = advance && advance.reason
                    ? advance.reason
                    : (advance && advance.roleSkillError
                        ? advance.roleSkillError
                        : 'learning_advance_failed');
                result.evaluated = false;
                result.skillGains = [];
                return result;
            }
            if (advance.increased > 0) {
                result.skillGains.push({
                    studentId: student.id,
                    studentName: student.name,
                    institutionId: institution.id,
                    institutionName: institution.name,
                    subjectId: advance.subjectId,
                    subjectName: advance.subjectName,
                    gain: advance.increased,
                    newLevel: advance.newLevel
                });
            }
        }

        // Read proficiencies via EducationLearning, not the projection.
        // See SUBJECT PROGRESS READS in the header.
        var proficiencyByKey = {};
        var proficiencies = _learning().getCharacterProficiencies(student.id);
        for (var p = 0; p < proficiencies.length; p++) {
            var prof = proficiencies[p];
            if (prof && typeof prof.id === 'string') {
                proficiencyByKey[prof.id] = prof.level || 0;
            }
        }

        var requiredDegreeCredits = 0;
        var creditsThisYear = 0;
        var completedThisYear = [];
        if (degree) {
            (degree.years || []).forEach(function (yearPlan) {
                if (yearPlan.year < Number(studentRecord.degreeEntryYear || 1)) return;
                (yearPlan.disciplines || []).forEach(function (item) {
                    if (item.classType !== 'optional') requiredDegreeCredits += Number(item.credits || 0);
                });
            });
            (degree.years || []).forEach(function (yearPlan) {
                if (yearPlan.year < Number(studentRecord.degreeEntryYear || 1) ||
                    yearPlan.year > degreeYear) return;
                (yearPlan.disciplines || []).forEach(function (item) {
                    var completionKey = yearPlan.year + ':' + item.id;
                    if (item.classType === 'optional' ||
                        (studentRecord.completedDisciplineIds || []).indexOf(completionKey) !== -1) return;
                    completedThisYear.push(completionKey);
                    creditsThisYear += Number(item.credits || 0);
                });
            });
        }
        var ready = _rules().isGraduationEligible({
            yearsEnrolled: yearsEnrolled,
            requiredYears: requiredYears,
            curriculum: degree ? [] : graduationCurriculum,
            proficiencyByKey: proficiencyByKey
        });
        if (degree && Number(studentRecord.earnedCredits || 0) + creditsThisYear < requiredDegreeCredits) {
            ready.eligible = false;
        }

        // Read literacy level via EducationLearning, not the projection.
        var literacyLevel = 0;
        var literacyRecord = _learning().getProficiency(
            student.id, { id: 'literacy', type: 'subject' }
        );
        if (typeof literacyRecord === 'number') {
            literacyLevel = literacyRecord;
        }

        var tier = _skillUtils().getTier(literacyLevel);
        result.stage = { id: tier.id, name: tier.name };

        if (ready.eligible) {
            result.readyForGraduation = true;
            result.readyDetails = {
                studentId: student.id,
                studentName: student.name,
                institutionId: institution.id,
                institutionName: institution.name,
                yearsEnrolled: yearsEnrolled,
                taughtRoles: degree ? [] : (institution.taughtRoles || []).slice(),
                degreeId: degree ? degree.id : null,
                degreeName: degree ? degree.name : null,
                qualificationTitle: degree ? degree.qualificationTitle : null,
                degreeYear: degreeYear,
                earnedCredits: degree ? Number(studentRecord.earnedCredits || 0) + creditsThisYear : null,
                requiredCredits: degree ? requiredDegreeCredits : null,
                stage: { id: tier.id, name: tier.name }
            };
        }

        var qualificationAwards = Array.isArray(studentRecord.qualificationAwards) ? studentRecord.qualificationAwards.slice() : [];
        var awardsEarnedThisYear = [];
        if (degree) {
            var degreeAwards = Array.isArray(degree.awards) && degree.awards.length
                ? degree.awards
                : [{ year: degree.durationYears, qualificationLevel: degree.qualificationLevel || 'bachelors',
                    qualificationTitle: degree.qualificationTitle || degree.name || 'Qualification' }];
            var eligibleAwards = window.EducationRules.getEligibleQualificationAwards(
                Object.assign({}, degree, { awards: degreeAwards }),
                studentRecord.degreeEntryYear || 1,
                degreeYear,
                Number(studentRecord.earnedCredits || 0) + creditsThisYear,
                qualificationAwards
            );
            eligibleAwards.forEach(function (award) {
                var earnedAward = {
                    year: award.year,
                    awardedYear: currentYear,
                    qualificationLevel: award.qualificationLevel,
                    qualificationTitle: award.qualificationTitle,
                    degreeId: degree.id,
                    degreeName: degree.name
                };
                qualificationAwards.push(earnedAward);
                awardsEarnedThisYear.push(Object.assign({}, earnedAward));
            });
        }

        // Persist the year marker only after all learning and readiness reads
        // have completed. Both annual entry points use this same primitive.
        if (degree) {
            var characterCommands = window.CharacterCommands;
            if (!characterCommands || typeof characterCommands.updateEducationDegreeProgress !== 'function') {
                result.error = 'character_degree_progress_command_unavailable';
                result.evaluated = false;
                result.skillGains = [];
                return result;
            }
            var characterProgressWrite = characterCommands.updateEducationDegreeProgress(
                student.id, institution.id, {
                    degreeId: degree.id,
                    degreeYear: degreeYear,
                    earnedCredits: Number(studentRecord.earnedCredits || 0) + creditsThisYear,
                    requiredCredits: requiredDegreeCredits,
                    qualificationAwards: qualificationAwards
                }
            );
            if (!characterProgressWrite || characterProgressWrite.success !== true) {
                result.error = 'character_degree_progress_write_failed';
                result.evaluated = false;
                result.skillGains = [];
                return result;
            }
        }

        var updatedStudents = (institution.students || []).map(function(record) {
            if (record && record.studentId === student.id && !record.graduated) {
                var existingHistory = Array.isArray(record.progressionHistory)
                    ? record.progressionHistory.slice() : [];
                var outcome = {
                    year: currentYear,
                    status: 'completed',
                    inputSnapshot: _cloneJson(inputSnapshot),
                    institutionId: institution.id,
                    skillGains: result.skillGains.map(function (gain) {
                        return {
                            subjectId: gain.subjectId,
                            subjectName: gain.subjectName,
                            gain: gain.gain,
                            newLevel: gain.newLevel
                        };
                    }),
                    degreeId: degree ? degree.id : null,
                    degreeYear: degree ? degreeYear : null,
                    creditsEarned: degree ? creditsThisYear : 0,
                    completedDisciplineIds: degree ? completedThisYear.slice() : [],
                    qualificationAwardsEarned: awardsEarnedThisYear.slice(),
                    readyForGraduation: result.readyForGraduation === true
                };
                var priorIndex = existingHistory.findIndex(function (entry) {
                    return entry && Number(entry.year) === Number(currentYear);
                });
                if (priorIndex >= 0) existingHistory[priorIndex] = outcome;
                else existingHistory.push(outcome);
                existingHistory.sort(function (a, b) {
                    return Number(a.year) - Number(b.year);
                });
                return Object.assign({}, record, {
                    lastAnnualProcessedYear: currentYear,
                    progressionHistory: existingHistory,
                    degreeYear: degree ? degreeYear : record.degreeYear,
                    earnedCredits: degree ? Number(record.earnedCredits || 0) + creditsThisYear : record.earnedCredits,
                    qualificationAwards: degree ? qualificationAwards : record.qualificationAwards,
                    completedDisciplineIds: degree
                        ? (record.completedDisciplineIds || []).concat(completedThisYear)
                        : record.completedDisciplineIds
                });
            }
            return record;
        });
        var markedInstitution = _state()._updateInstitution(institution.id, {
            students: updatedStudents
        });
        if (!markedInstitution) {
            result.error = 'annual_processing_marker_failed';
            result.evaluated = false;
            result.skillGains = [];
            return result;
        }

        return result;
    }

    function _advanceStudentYear(studentRecord, institution, currentYear, shouldPersist) {
        var failureResult = {
            studentId: studentRecord && studentRecord.studentId,
            skillGains: [],
            readyForGraduation: false,
            readyDetails: null,
            stage: null,
            evaluated: false,
            error: null
        };
        var preflightStudent = _getCharacterById(studentRecord.studentId);
        if (!preflightStudent || preflightStudent.isDeceased ||
            currentYear - studentRecord.enrollmentYear < 1 ||
            (Array.isArray(studentRecord.progressionHistory) &&
                studentRecord.progressionHistory.some(function (entry) {
                    return entry && Number(entry.year) === Number(currentYear) &&
                        entry.status === 'completed';
                })) ||
            (typeof studentRecord.lastAnnualProcessedYear === 'number' &&
                studentRecord.lastAnnualProcessedYear >= currentYear) ||
            typeof institution.skillGainPerYear !== 'number' ||
            !isFinite(institution.skillGainPerYear) ||
            institution.skillGainPerYear < 0) {
            return _advanceStudentYearWithinTransaction(studentRecord, institution, currentYear);
        }

        var TX = window.CrossDomainTransaction;
        var ES = window.EducationState;
        var CS = window.CharacterState;
        var RC = window.RoleCommands;
        if (!TX || typeof TX.execute !== 'function' ||
            !ES || typeof ES._transactionSnapshotInstitution !== 'function' ||
            typeof ES._transactionRestoreInstitution !== 'function' ||
            typeof ES._transactionDiscardNotifications !== 'function' ||
            typeof ES._transactionFlushNotifications !== 'function' ||
            !CS || typeof CS._transactionSnapshotCharacter !== 'function' ||
            typeof CS._transactionRestoreCharacter !== 'function' ||
            typeof CS._transactionDiscardChanges !== 'function' ||
            typeof CS._transactionFlushChanges !== 'function' ||
            !RC || typeof RC._transactionDiscardEvents !== 'function' ||
            typeof RC._transactionFlushEvents !== 'function') {
            failureResult.error = 'annual_learning_transaction_dependencies_missing';
            return failureResult;
        }

        var characterSnapshot = null;
        var institutionSnapshot = null;
        var innerResult = null;
        var transaction = TX.execute({
            id: 'education-annual-student-' + studentRecord.studentId + '-' + currentYear,
            context: {
                studentId: studentRecord.studentId,
                institutionId: institution.id,
                year: currentYear
            },
            participants: [{
                name: 'annual-student-learning',
                prepare: function () {
                    if (TX.isActive() !== true) return { success: false, reason: 'Transaction did not activate.' };
                    return { success: true };
                },
                snapshot: function () {
                    characterSnapshot = CS._transactionSnapshotCharacter(studentRecord.studentId);
                    institutionSnapshot = ES._transactionSnapshotInstitution(institution.id);
                    if (!characterSnapshot) throw new Error('Student character snapshot unavailable.');
                    if (!institutionSnapshot) throw new Error('Institution snapshot unavailable.');
                    return { character: characterSnapshot, institution: institutionSnapshot };
                },
                apply: function () {
                    innerResult = _advanceStudentYearWithinTransaction(
                        studentRecord, institution, currentYear
                    );
                    if (innerResult && innerResult.error) {
                        if (innerResult.error === 'student_not_found' ||
                            innerResult.error === 'student_deceased' ||
                            innerResult.error === 'invalid_skill_gain_configuration') {
                            return { success: true };
                        }
                        return { success: false, reason: innerResult.error };
                    }
                    return { success: true };
                },
                rollback: function (snapshot) {
                    var errors = [];
                    var characterRestore = CS._transactionRestoreCharacter(snapshot.character);
                    if (!characterRestore || characterRestore.success !== true) {
                        errors.push(characterRestore && characterRestore.reason || 'Character rollback failed.');
                    }
                    var institutionRestore = ES._transactionRestoreInstitution(snapshot.institution);
                    if (!institutionRestore || institutionRestore.success !== true) {
                        errors.push(institutionRestore && institutionRestore.reason || 'Institution rollback failed.');
                    }
                    ES._transactionDiscardNotifications();
                    CS._transactionDiscardChanges();
                    RC._transactionDiscardEvents();
                    return errors.length
                        ? { success: false, reason: errors.join(' | ') }
                        : { success: true };
                },
                afterCommit: function () {
                    ES._transactionFlushNotifications();
                    CS._transactionFlushChanges();
                    RC._transactionFlushEvents();
                }
            }],
            persist: shouldPersist === true ? function () {
                return _commands().persist();
            } : undefined
        });

        if (!transaction || transaction.success !== true) {
            failureResult.error = transaction && transaction.reason
                ? transaction.reason
                : 'annual_learning_transaction_failed';
            failureResult.transactionCode = transaction && transaction.code;
            failureResult.rolledBack = transaction && transaction.rolledBack === true;
            failureResult.rollbackErrors = transaction && transaction.rollbackErrors || [];
            return failureResult;
        }
        return innerResult || failureResult;
    }

    // =========================================================================
    // 3. PIPELINE STEPS
    // =========================================================================

    function _stepLearningAndReadiness(currentYear, results, shouldPersist) {
        var institutions = _state()._getAllInstitutionsCanonical();

        for (var i = 0; i < institutions.length; i++) {
            var inst = institutions[i];
            if (inst.status === 'demolished') continue;
            if (!inst.students || inst.students.length === 0) continue;

            var students = inst.students.slice();
            for (var j = 0; j < students.length; j++) {
                var rec = students[j];
                if (rec.graduated) continue;

                var currentInstitution = _state()._getInstitutionCanonical(inst.id) || inst;
                var r = _advanceStudentYear(rec, currentInstitution, currentYear, shouldPersist);

                if (r.error === 'student_deceased' || r.error === 'student_not_found') {
                    var withdrew = _commands().withdrawStudent(
                        inst.id,
                        rec.studentId,
                        r.error === 'student_deceased'
                            ? 'Student deceased'
                            : 'Student record missing',
                        r.error === 'student_deceased' && Number.isInteger(Number(r.deathYear))
                            ? Number(r.deathYear) : currentYear
                    );
                    if (withdrew.success) {
                        results.withdrawals.push({
                            studentId: rec.studentId,
                            institutionId: inst.id,
                            reason: r.error
                        });
                    } else {
                        results.errors.push({
                            scope: 'withdrawal',
                            institutionId: inst.id,
                            studentId: rec.studentId,
                            error: withdrew.reason || 'Student withdrawal failed.',
                            rollbackErrors: withdrew.rollbackErrors || [],
                            characterRollback: withdrew.characterRollback || null
                        });
                        if ((withdrew.rollbackErrors && withdrew.rollbackErrors.length) ||
                            (withdrew.characterRollback && withdrew.characterRollback.success !== true)) {
                            results.persistenceBlocked = true;
                        }
                    }
                    continue;
                }

                if (r.error) {
                    results.errors.push({
                        scope: 'learning',
                        institutionId: inst.id,
                        institutionName: inst.name,
                        studentId: rec.studentId,
                        error: r.error,
                        rolledBack: r.rolledBack === true,
                        rollbackErrors: r.rollbackErrors || []
                    });
                    if (r.rollbackErrors && r.rollbackErrors.length) {
                        results.persistenceBlocked = true;
                    }
                    continue;
                }

                if (r.evaluated) {
                    results._evaluatedStudentIds[rec.studentId] = true;
                }

                for (var s = 0; s < r.skillGains.length; s++) {
                    results.skillGains.push(r.skillGains[s]);
                }

                if (r.readyForGraduation) {
                    results.readyForGraduation.push(r.readyDetails);
                }
            }
        }
    }

    function _stepBudgetAllocation(currentYear, results, shouldPersist) {
        var places = _getPlaces();
        var settlementState = _getSettlementState();

        var budgetResults = {
            settlements: [],
            totalBudget: 0,
            totalInstitutions: 0
        };

        for (var i = 0; i < places.length; i++) {
            var place = places[i];

            var educationBudget = settlementState.getEducationBudget(place.id);
            if (educationBudget === null ||
                educationBudget === undefined ||
                educationBudget <= 0) continue;

            var allocated = _commands().receiveSettlementBudget(
                place.id,
                educationBudget,
                currentYear,
                { persist: shouldPersist !== false }
            );
            if (!allocated.success) {
                results.errors.push({
                    scope: 'budget',
                    locationId: place.id,
                    locationName: place.displayName,
                    error: allocated.reason,
                    transactionCode: allocated.transactionCode || null,
                    rollbackErrors: allocated.rollbackErrors || []
                });
                if (allocated.rollbackErrors && allocated.rollbackErrors.length) {
                    results.persistenceBlocked = true;
                }
                continue;
            }

            budgetResults.settlements.push({
                locationId: place.id,
                locationName: place.displayName,
                budget: educationBudget,
                institutions: allocated.institutions,
                perInstitution: allocated.perInstitution
            });
            budgetResults.totalBudget += educationBudget;
            budgetResults.totalInstitutions += allocated.institutions;
        }

        results.budgetProcessing = budgetResults;
    }

    function _stepSchoolFinances(currentYear, results) {
        var finances = _commands().processAllSchoolFinances(currentYear);
        if (!finances.success) {
            results.errors.push({ scope: 'finances', error: finances.reason });
            results.finances = { success: false, reason: finances.reason };
            return;
        }
        results.finances = {
            success: true,
            publicFunding: finances.publicFunding,
            privateProfits: finances.privateProfits,
            totalFunding: finances.totalFunding,
            totalProfit: finances.totalProfit,
            errors: finances.errors
        };
        for (var i = 0; i < finances.errors.length; i++) {
            var financeError = finances.errors[i];
            results.errors.push(Object.assign({ scope: 'finances' }, financeError));
            if (financeError && (financeError.partial === true ||
                financeError.compensationSucceeded === false ||
                (financeError.rollbackErrors && financeError.rollbackErrors.length))) {
                results.persistenceBlocked = true;
            }
        }
    }

    // =========================================================================
    // 4. PUBLIC ENTRY POINTS
    // =========================================================================

    /**
     * Run the annual education pipeline.
     *
     * @param {number} [year]        - The year to process. Defaults to current.
     * @param {Object} [options]
     * @param {boolean} [options.autoGraduate=false]
     *        If true, students ready to graduate are graduated this run.
     *        Only auto-graduates when the institution teaches at most one role,
     *        since otherwise a role choice is required.
     * @param {boolean} [options.processFinances=true]
     * @param {boolean} [options.processBudgets=true]
     * @param {boolean} [options.persist=true]
     * @returns {Object} Structured result envelope.
     */
    function processAnnualEducation(year, options) {
        options = options || {};

        var currentYear = (year !== undefined) ? year : _getCurrentYear();
        if (Number(currentYear) !== Number(_getCurrentYear())) {
            return {
                year: currentYear,
                success: false,
                status: 'failed',
                processedStudentCount: 0,
                skillGains: [],
                withdrawals: [],
                readyForGraduation: [],
                graduations: [],
                tuitionPayments: [],
                finances: null,
                budgetProcessing: null,
                errors: [{
                    scope: 'historical_replay',
                    error: 'Annual Education cannot process a non-current year: learning, tuition, budgets and school finance do not yet support complete year-keyed replacement and reversal.'
                }]
            };
        }
        _ensureEducationStateHydrated();
        var autoGraduate = options.autoGraduate === true;
        var processFinances = options.processFinances !== false;
        var processBudgets = options.processBudgets !== false;
        var shouldPersist = options.persist !== false;

        var results = {
            year: currentYear,
            success: true,
            status: 'completed',
            processedStudentCount: 0,
            skillGains: [],
            withdrawals: [],
            readyForGraduation: [],
            graduations: [],
            tuitionPayments: [],
            tuitionReversals: [],
            finances: null,
            budgetProcessing: null,
            errors: [],
            persistenceBlocked: false,
            _evaluatedStudentIds: {}
        };

        // Step 1+2: learning and readiness.
        _stepLearningAndReadiness(currentYear, results, shouldPersist);

        // Continuing tuition is charged after withdrawals but before graduation,
        // so the final academic year is paid and no post-graduation year is billed.
        var annualInstitutions = _state()._getAllInstitutionsCanonical();
        for (var ti = 0; ti < annualInstitutions.length; ti++) {
            var tuitionInstitution = _state()._getInstitutionCanonical(annualInstitutions[ti].id);
            if (!tuitionInstitution || tuitionInstitution.status === 'demolished') continue;
            var activeTuitionStudents = (tuitionInstitution.students || []).slice();
            for (var tj = 0; tj < activeTuitionStudents.length; tj++) {
                var tuitionStudent = activeTuitionStudents[tj];
                if (!tuitionStudent || tuitionStudent.graduated) continue;
                if (Number(currentYear) <= Number(tuitionStudent.enrollmentYear)) continue;
                var tuitionResult = _commands().chargeAnnualTuition(
                    tuitionInstitution.id, tuitionStudent.studentId, currentYear,
                    { persist: shouldPersist }
                );
                if (tuitionResult && tuitionResult.success && tuitionResult.amount > 0) {
                    results.tuitionPayments.push({
                        institutionId: tuitionInstitution.id,
                        studentId: tuitionStudent.studentId,
                        amount: tuitionResult.amount,
                        householdId: tuitionResult.householdId || null,
                        year: currentYear
                    });
                } else if (tuitionResult && tuitionResult.unpaid) {
                    results.errors.push({
                        scope: 'tuition',
                        institutionId: tuitionInstitution.id,
                        studentId: tuitionStudent.studentId,
                        amount: tuitionResult.amount || 0,
                        error: tuitionResult.reason || 'Tuition remains unpaid'
                    });
                } else if (tuitionResult && tuitionResult.success !== true) {
                    results.errors.push({
                        scope: 'tuition',
                        institutionId: tuitionInstitution.id,
                        studentId: tuitionStudent.studentId,
                        error: tuitionResult.reason || 'Tuition charge failed',
                        rolledBack: tuitionResult.rolledBack === true,
                        rollbackErrors: tuitionResult.rollbackErrors || [],
                        partial: tuitionResult.partial === true
                    });
                    if (tuitionResult.partial === true ||
                        (tuitionResult.rollbackErrors && tuitionResult.rollbackErrors.length)) {
                        results.persistenceBlocked = true;
                    }
                }
            }
        }

        // Withdrawn students leave the active roster, but retained payments
        // still need reversal for every paid year after their withdrawal.
        for (var awi = 0; awi < annualInstitutions.length; awi++) {
            var archiveInstitution = _state()._getInstitutionCanonical(annualInstitutions[awi].id);
            if (!archiveInstitution || archiveInstitution.status === 'demolished') continue;
            var archivedWithdrawals = Array.isArray(archiveInstitution.withdrawals)
                ? archiveInstitution.withdrawals.slice() : [];
            for (var aw = 0; aw < archivedWithdrawals.length; aw++) {
                var withdrawnStudent = archivedWithdrawals[aw];
                if (!withdrawnStudent || !withdrawnStudent.studentId) continue;
                var withdrawnYear = _getArchivedWithdrawalYear(withdrawnStudent);
                if (!Number.isInteger(withdrawnYear)) continue;
                var attemptedTuitionYears = Object.create(null);
                var paidTuitionHistory = Array.isArray(withdrawnStudent.tuitionPayments)
                    ? withdrawnStudent.tuitionPayments.slice() : [];
                for (var py = 0; py < paidTuitionHistory.length; py++) {
                    var paidTuition = paidTuitionHistory[py];
                    var paidYear = Number(paidTuition && paidTuition.year);
                    if (!paidTuition || paidTuition.status !== 'paid' ||
                        !Number.isInteger(paidYear) || paidYear <= withdrawnYear ||
                        attemptedTuitionYears[paidYear]) continue;
                    attemptedTuitionYears[paidYear] = true;
                    var reversalResult = _commands().chargeAnnualTuition(
                        archiveInstitution.id, withdrawnStudent.studentId, paidYear,
                        {
                            persist: shouldPersist,
                            withdrawalEpisodeId: withdrawnStudent.withdrawalEpisodeId
                        }
                    );
                    if (!reversalResult || reversalResult.success !== true) {
                        results.errors.push({
                            scope: 'tuition_reversal',
                            institutionId: archiveInstitution.id,
                            studentId: withdrawnStudent.studentId,
                            year: paidYear,
                            error: reversalResult && reversalResult.reason || 'Withdrawn-student tuition reversal failed',
                            rolledBack: reversalResult && reversalResult.rolledBack === true,
                            rollbackErrors: reversalResult && reversalResult.rollbackErrors || [],
                            partial: reversalResult && reversalResult.partial === true
                        });
                        if (reversalResult && (reversalResult.partial === true ||
                            (reversalResult.rollbackErrors && reversalResult.rollbackErrors.length))) {
                            results.persistenceBlocked = true;
                        }
                    }
                }
            }
        }

        _reconcileArchivedGraduateTuition(annualInstitutions, results, shouldPersist);

        // Auto-graduation (optional).
        if (autoGraduate) {
            for (var i = 0; i < results.readyForGraduation.length; i++) {
                var ready = results.readyForGraduation[i];
                if (ready.taughtRoles.length > 1) continue;
                var roleToGrant = ready.taughtRoles.length === 1 ? ready.taughtRoles[0] : null;

                var grad = _commands().graduateStudent(
                    ready.institutionId,
                    ready.studentId,
                    currentYear,
                    roleToGrant,
                    { persist: shouldPersist }
                );
                if (grad.success) {
                    results.graduations.push({
                        studentId: ready.studentId,
                        studentName: ready.studentName,
                        institutionId: ready.institutionId,
                        institutionName: ready.institutionName,
                        grantedRole: grad.grantedRole,
                        year: currentYear
                    });
                } else {
                    results.errors.push({
                        scope: 'graduation',
                        institutionId: ready.institutionId,
                        studentId: ready.studentId,
                        error: grad.reason,
                        transactionCode: grad.transactionCode || null,
                        rollbackErrors: grad.rollbackErrors || []
                    });
                    if (grad.rollbackErrors && grad.rollbackErrors.length) {
                        results.persistenceBlocked = true;
                    }
                }
            }
        }

        // Step 3: settlement education budget allocation (before finances).
        if (processBudgets) {
            _stepBudgetAllocation(currentYear, results, shouldPersist);
        }

        // Step 4: school finances.
        if (processFinances && shouldPersist) {
            _stepSchoolFinances(currentYear, results);
        } else if (processFinances && !shouldPersist) {
            results.errors.push({
                scope: 'finances',
                error: 'School finance stage was skipped because it requires durable persistence and persist:false was requested.'
            });
        }

        // Final flush for successful writes that do not own an earlier stage commit.
        if (shouldPersist && !results.persistenceBlocked) {
            try {
                var persistOk = _commands().persist();
                if (persistOk === false) {
                    var reason = 'EducationCommands.persist() returned false';
                    if (typeof window.getLastSaveError === 'function') {
                        var lastErr = window.getLastSaveError();
                        if (lastErr && lastErr.message) reason = lastErr.message;
                    }
                    results.errors.push({ scope: 'persist', error: reason });
                }
            } catch (e) {
                results.errors.push({
                    scope: 'persist',
                    error: e.message || 'Unknown persistence error'
                });
            }
        } else if (shouldPersist && results.persistenceBlocked) {
            results.errors.push({
                scope: 'persist',
                error: 'Final flush skipped because an earlier stage could not confirm rollback.'
            });
        }

        // Fatal vs non-fatal error classification.
        var fatalErrors = results.errors.filter(function (e) {
            return e.scope === 'persist' || e.scope === 'learning' ||
                e.scope === 'withdrawal' || e.scope === 'tuition_reversal';
        });

        results.success = fatalErrors.length === 0;

        if (results.errors.length > 0) {
            results.status = fatalErrors.length > 0 ? 'partial' : 'completed_with_errors';
        }

        _reconcileArchivedGraduateTuition([refreshedForTuition], results, shouldPersist);

        results.processedStudentCount = _uniqueTouchedStudents(results).length;
        delete results._evaluatedStudentIds;

        return results;
    }

    /**
     * Run the annual pipeline for a single institution.
     * Uses the same per-student and tuition transaction boundaries as
     * processAnnualEducation. It does not allocate settlement budgets. When
     * persistence is enabled (the default), it commits student and tuition
     * stages and performs a final flush for withdrawals. School finance runs
     * unless disabled; persist:false skips finance because its domain commands
     * own durable commits.
     *
     * Returns the same envelope shape as processAnnualEducation, minus
     * budgetProcessing and settlements (which are settlement-level).
     */
    function processAnnualInstitution(institutionId, year, options) {
        options = options || {};
        var currentYear = (year !== undefined) ? year : _getCurrentYear();
        if (Number(currentYear) !== Number(_getCurrentYear())) {
            return {
                institutionId: institutionId,
                year: currentYear,
                status: 'failed',
                success: false,
                skillGains: [],
                withdrawals: [],
                readyForGraduation: [],
                graduations: [],
                finances: null,
                errors: [{
                    scope: 'historical_replay',
                    error: 'Annual Education cannot process a non-current year: student progression, tuition and school finance do not yet support complete year-keyed replacement and reversal.'
                }],
                processedStudentCount: 0
            };
        }
        _ensureEducationStateHydrated();
        var processFinance = options.processFinance !== false;
        var shouldPersist = options.persist !== false;

        var inst = _state()._getInstitutionCanonical(institutionId);
        if (!inst) {
            return {
                institutionId: institutionId,
                status: 'failed',
                success: false,
                error: 'institution_not_found',
                skillGains: [],
                withdrawals: [],
                readyForGraduation: [],
                graduations: [],
                finances: null,
                errors: [{ scope: 'lookup', error: 'institution_not_found' }],
                processedStudentCount: 0
            };
        }

        var results = {
            institutionId: inst.id,
            institutionName: inst.name,
            year: currentYear,
            success: true,
            status: 'completed',
            processedStudentCount: 0,
            skillGains: [],
            withdrawals: [],
            readyForGraduation: [],
            graduations: [],
            tuitionPayments: [],
            tuitionReversals: [],
            finances: null,
            errors: [],
            persistenceBlocked: false,
            _evaluatedStudentIds: {}
        };

        if (inst.status === 'demolished') {
            results.status = 'skipped';
            results.success = true;
            results.errors.push({ scope: 'status', error: 'institution_demolished' });
            delete results._evaluatedStudentIds;
            return results;
        }

        var students = (inst.students || []).slice();

        for (var j = 0; j < students.length; j++) {
            var rec = students[j];
            if (rec.graduated) continue;

            var currentInstitution = _state()._getInstitutionCanonical(inst.id) || inst;
            var r = _advanceStudentYear(rec, currentInstitution, currentYear, shouldPersist);

            if (r.error === 'student_deceased' || r.error === 'student_not_found') {
                var withdrew = _commands().withdrawStudent(
                    inst.id,
                    rec.studentId,
                    r.error === 'student_deceased' ? 'Student deceased' : 'Student record missing',
                    r.error === 'student_deceased' && Number.isInteger(Number(r.deathYear))
                        ? Number(r.deathYear) : currentYear
                );
                if (withdrew.success) {
                    results.withdrawals.push({
                        studentId: rec.studentId,
                        reason: r.error
                    });
                } else {
                    results.errors.push({
                        scope: 'withdrawal',
                        institutionId: inst.id,
                        studentId: rec.studentId,
                        error: withdrew.reason || 'Student withdrawal failed.',
                        rollbackErrors: withdrew.rollbackErrors || [],
                        characterRollback: withdrew.characterRollback || null
                    });
                    if ((withdrew.rollbackErrors && withdrew.rollbackErrors.length) ||
                        (withdrew.characterRollback && withdrew.characterRollback.success !== true)) {
                        results.persistenceBlocked = true;
                    }
                }
                continue;
            }

            if (r.error) {
                results.errors.push({
                    scope: 'learning',
                    institutionId: inst.id,
                    institutionName: inst.name,
                    studentId: rec.studentId,
                    error: r.error,
                    rolledBack: r.rolledBack === true,
                    rollbackErrors: r.rollbackErrors || []
                });
                if (r.rollbackErrors && r.rollbackErrors.length) {
                    results.persistenceBlocked = true;
                }
                continue;
            }

            if (r.evaluated) {
                results._evaluatedStudentIds[rec.studentId] = true;
            }

            for (var s = 0; s < r.skillGains.length; s++) {
                results.skillGains.push(r.skillGains[s]);
            }

            if (r.readyForGraduation) {
                results.readyForGraduation.push(r.readyDetails);
            }
        }

        // Standalone institution runs use the same annual tuition ledger.
        results.tuitionPayments = [];
        var refreshedForTuition = _state()._getInstitutionCanonical(inst.id) || inst;
        var tuitionRoster = (refreshedForTuition.students || []).slice();
        for (var tj = 0; tj < tuitionRoster.length; tj++) {
            var tuitionStudent = tuitionRoster[tj];
            if (!tuitionStudent || tuitionStudent.graduated ||
                Number(currentYear) <= Number(tuitionStudent.enrollmentYear)) continue;
            var tuitionResult = _commands().chargeAnnualTuition(
                inst.id, tuitionStudent.studentId, currentYear,
                { persist: shouldPersist }
            );
            if (tuitionResult && tuitionResult.success && tuitionResult.amount > 0) {
                results.tuitionPayments.push({
                    institutionId: inst.id, studentId: tuitionStudent.studentId,
                    amount: tuitionResult.amount, householdId: tuitionResult.householdId || null,
                    year: currentYear
                });
            } else if (tuitionResult && tuitionResult.unpaid) {
                results.errors.push({scope:'tuition',studentId:tuitionStudent.studentId,
                    amount:tuitionResult.amount||0,error:tuitionResult.reason||'Tuition remains unpaid'});
            } else if (tuitionResult && tuitionResult.success !== true) {
                results.errors.push({
                    scope: 'tuition',
                    studentId: tuitionStudent.studentId,
                    error: tuitionResult.reason || 'Tuition charge failed',
                    rolledBack: tuitionResult.rolledBack === true,
                    rollbackErrors: tuitionResult.rollbackErrors || [],
                    partial: tuitionResult.partial === true
                });
                if (tuitionResult.partial === true ||
                    (tuitionResult.rollbackErrors && tuitionResult.rollbackErrors.length)) {
                    results.persistenceBlocked = true;
                }
            }
        }

        // Standalone institution runs must reconcile the same archived
        // withdrawn-student tuition outcomes as the settlement-wide runner.
        var archivedWithdrawalsForInstitution = Array.isArray(refreshedForTuition.withdrawals)
            ? refreshedForTuition.withdrawals.slice() : [];
        for (var aw = 0; aw < archivedWithdrawalsForInstitution.length; aw++) {
            var archivedStudent = archivedWithdrawalsForInstitution[aw];
            if (!archivedStudent || !archivedStudent.studentId) continue;
            var archivedWithdrawalYear = _getArchivedWithdrawalYear(archivedStudent);
            if (!Number.isInteger(archivedWithdrawalYear)) continue;
            var attemptedInstitutionTuitionYears = Object.create(null);
            var archivedPayments = Array.isArray(archivedStudent.tuitionPayments)
                ? archivedStudent.tuitionPayments.slice() : [];
            for (var ap = 0; ap < archivedPayments.length; ap++) {
                var archivedPayment = archivedPayments[ap];
                var archivedPaymentYear = Number(archivedPayment && archivedPayment.year);
                if (!archivedPayment || archivedPayment.status !== 'paid' ||
                    !Number.isInteger(archivedPaymentYear) ||
                    archivedPaymentYear <= archivedWithdrawalYear ||
                    attemptedInstitutionTuitionYears[archivedPaymentYear]) continue;
                attemptedInstitutionTuitionYears[archivedPaymentYear] = true;
                var archivedReversal = _commands().chargeAnnualTuition(
                    inst.id, archivedStudent.studentId, archivedPaymentYear,
                    {
                        persist: shouldPersist,
                        withdrawalEpisodeId: archivedStudent.withdrawalEpisodeId
                    }
                );
                if (!archivedReversal || archivedReversal.success !== true) {
                    results.errors.push({
                        scope: 'tuition_reversal',
                        institutionId: inst.id,
                        studentId: archivedStudent.studentId,
                        year: archivedPaymentYear,
                        error: archivedReversal && archivedReversal.reason ||
                            'Withdrawn-student tuition reversal failed'
                    });
                    if (archivedReversal && (archivedReversal.partial === true ||
                        (archivedReversal.rollbackErrors && archivedReversal.rollbackErrors.length))) {
                        results.persistenceBlocked = true;
                    }
                }
            }
        }

        results.processedStudentCount = _uniqueTouchedStudents(results).length;
        delete results._evaluatedStudentIds;

        if (processFinance && shouldPersist) {
            if (inst.ownershipType === 'public') {
                var fr = null;
                try {
                    fr = _commands().applyGovernmentFunding(inst.id, currentYear);
                } catch (fundingError) {
                    fr = {
                        success: false,
                        reason: fundingError.message || 'Public funding processing threw.',
                        partial: true,
                        compensationSucceeded: false
                    };
                }
                if (fr.success) {
                    results.finances = {
                        type: 'public',
                        funding: fr.funding,
                        studentCount: fr.studentCount
                    };
                } else {
                    results.errors.push({
                        scope: 'finances',
                        error: fr.reason,
                        partial: fr.partial === true,
                        compensationSucceeded: fr.compensationSucceeded,
                        rollbackErrors: fr.rollbackErrors || []
                    });
                    if (fr.partial === true || fr.compensationSucceeded === false ||
                        (fr.rollbackErrors && fr.rollbackErrors.length)) {
                        results.persistenceBlocked = true;
                    }
                }
            } else if (inst.ownershipType === 'private') {
                var pr = null;
                try {
                    pr = _commands().processPrivateSchoolProfit(inst.id, currentYear);
                } catch (profitError) {
                    pr = {
                        success: false,
                        reason: profitError.message || 'Private school profit processing threw.',
                        partial: true,
                        compensationSucceeded: false
                    };
                }
                if (pr.success) {
                    results.finances = {
                        type: 'private',
                        profit: pr.profit,
                        ownerId: pr.ownerId,
                        ownerType: pr.ownerType
                    };
                } else {
                    results.errors.push({
                        scope: 'finances',
                        error: pr.reason,
                        partial: pr.partial === true,
                        compensationSucceeded: pr.compensationSucceeded,
                        rollbackErrors: pr.rollbackErrors || []
                    });
                    if (pr.partial === true || pr.compensationSucceeded === false ||
                        (pr.rollbackErrors && pr.rollbackErrors.length)) {
                        results.persistenceBlocked = true;
                    }
                }
            }
        } else if (processFinance && !shouldPersist) {
            results.errors.push({
                scope: 'finances',
                error: 'School finance stage was skipped because it requires durable persistence and persist:false was requested.'
            });
        }

        if (shouldPersist && !results.persistenceBlocked) {
            try {
                var institutionPersisted = _commands().persist();
                if (institutionPersisted === false) {
                    results.errors.push({
                        scope: 'persist',
                        error: 'EducationCommands.persist() returned false'
                    });
                }
            } catch (persistError) {
                results.errors.push({
                    scope: 'persist',
                    error: persistError.message || 'Institution annual persistence failed.'
                });
            }
        } else if (shouldPersist && results.persistenceBlocked) {
            results.errors.push({
                scope: 'persist',
                error: 'Final institution flush skipped because an earlier stage could not confirm rollback.'
            });
        }

        var fatalErrors = results.errors.filter(function (e) {
            return e.scope === 'learning' || e.scope === 'withdrawal' ||
                e.scope === 'tuition_reversal' || e.scope === 'persist';
        });
        results.success = fatalErrors.length === 0;

        if (results.errors.length > 0) {
            results.status = fatalErrors.length > 0 ? 'partial' : 'completed_with_errors';
        }

        return results;
    }

    /**
     * Backwards-compatible alias. Delegates to EducationQueries.
     */
    function getStudentsReadyForGraduation(institutionId, year) {
        return _queries().getStudentsReadyForGraduation(institutionId, year);
    }

    // =========================================================================
    // 5. INTERNAL HELPERS
    // =========================================================================

    /**
     * Returns the set of unique student IDs the pipeline touched.
     *
     * Counts:
     *   - skillGains         (student gained skill)
     *   - readyForGraduation (student was evaluated AND is ready)
     *   - withdrawals        (student was withdrawn)
     *   - graduations        (student was graduated by autoGraduate)
     *   - _evaluatedStudentIds (student was evaluated, whether or not
     *                          they gained skill or became ready)
     *
     * See PROCESSED STUDENT COUNT in the header.
     */
    function _getArchivedWithdrawalYear(record) {
        if (!record || typeof record !== 'object') return null;
        var rawYear = record.withdrawalYear !== undefined && record.withdrawalYear !== null
            ? record.withdrawalYear : record.withdrawnYear;
        if (rawYear === undefined || rawYear === null || rawYear === '') return null;
        var year = Number(rawYear);
        return Number.isInteger(year) ? year : null;
    }

    function _isValidAnnualWorldYear(year) {
        return Number.isInteger(year) &&
            (typeof window.isValidYear === 'function'
                ? window.isValidYear(year) === true
                : year >= -10000 && year <= 9999);
    }

    /**
     * Graduation can be corrected after tuition was already paid. Reconcile
     * only recorded payment years affected by the effective graduation year:
     * refund paid outcomes after graduation and restore outcomes previously
     * reversed solely because graduation was earlier. No new historical years
     * are invented.
     */
    function _reconcileArchivedGraduateTuition(institutionRefs, results, shouldPersist) {
        if (!Array.isArray(results.tuitionReversals)) results.tuitionReversals = [];
        if (!Array.isArray(results.errors)) results.errors = [];

        for (var ii = 0; ii < institutionRefs.length; ii++) {
            var institutionRef = institutionRefs[ii];
            if (!institutionRef || !institutionRef.id) continue;
            var institution = _state()._getInstitutionCanonical(institutionRef.id);
            if (!institution || institution.status === 'demolished') continue;

            var graduates = Array.isArray(institution.graduates) ? institution.graduates.slice() : [];
            for (var gi = 0; gi < graduates.length; gi++) {
                var graduate = graduates[gi];
                if (!graduate || !graduate.studentId) continue;

                var rawGraduationYear = graduate.graduationYear;
                var graduationYear = Number(rawGraduationYear);
                var payments = Array.isArray(graduate.tuitionPayments) ? graduate.tuitionPayments.slice() : [];
                var hasRelevantPayment = payments.some(function (payment) {
                    return payment && (payment.status === 'paid' ||
                        (payment.status === 'reversed' &&
                         payment.reversalReason === 'Student graduated before the selected tuition year'));
                });
                if (rawGraduationYear === undefined || rawGraduationYear === null ||
                    rawGraduationYear === '' || !_isValidAnnualWorldYear(graduationYear)) {
                    if (hasRelevantPayment) {
                        results.errors.push({
                            scope: 'graduate_tuition_reversal',
                            institutionId: institution.id,
                            studentId: graduate.studentId,
                            error: 'Graduate tuition has paid records but no valid graduation year; refusing an unsafe reversal.'
                        });
                    }
                    continue;
                }

                var attemptedYears = Object.create(null);
                for (var pi = 0; pi < payments.length; pi++) {
                    var payment = payments[pi];
                    if (!payment || (payment.status !== 'paid' && payment.status !== 'reversed')) continue;
                    var rawPaymentYear = payment.year;
                    var paymentYear = Number(rawPaymentYear);
                    if (rawPaymentYear === undefined || rawPaymentYear === null ||
                        rawPaymentYear === '' || !_isValidAnnualWorldYear(paymentYear)) {
                        results.errors.push({
                            scope: 'graduate_tuition_reversal',
                            institutionId: institution.id,
                            studentId: graduate.studentId,
                            error: 'Graduate tuition contains a payment with no valid year; refusing an unsafe correction.'
                        });
                        continue;
                    }
                    var shouldReverse = payment.status === 'paid' && paymentYear > graduationYear;
                    var shouldReactivate = payment.status === 'reversed' &&
                        payment.reversalReason === 'Student graduated before the selected tuition year' &&
                        paymentYear <= graduationYear;
                    if ((!shouldReverse && !shouldReactivate) || attemptedYears[paymentYear]) continue;
                    attemptedYears[paymentYear] = true;

                    var correction = null;
                    try {
                        correction = _commands().chargeAnnualTuition(
                            institution.id,
                            graduate.studentId,
                            paymentYear,
                            {
                                persist: shouldPersist,
                                graduationYear: graduationYear
                            }
                        );
                    } catch (correctionError) {
                        correction = {
                            success: false,
                            reason: correctionError && correctionError.message || 'Graduate tuition correction threw.'
                        };
                    }

                    if (shouldReverse && correction && correction.success === true &&
                        correction.reversed === true) {
                        results.tuitionReversals.push({
                            institutionId: institution.id,
                            studentId: graduate.studentId,
                            graduationYear: graduationYear,
                            year: paymentYear,
                            amount: correction.refundedAmount || 0,
                            householdId: correction.householdId || null
                        });
                    } else if (shouldReactivate && correction && correction.success === true &&
                        correction.amount > 0) {
                        results.tuitionPayments.push({
                            institutionId: institution.id,
                            studentId: graduate.studentId,
                            graduationYear: graduationYear,
                            year: paymentYear,
                            amount: correction.amount,
                            householdId: correction.householdId || null,
                            reactivated: true
                        });
                    } else if (!correction || correction.success !== true ||
                        (shouldReactivate && correction.unpaid === true)) {
                        results.errors.push({
                            scope: shouldReactivate ? 'graduate_tuition_reactivation' : 'graduate_tuition_reversal',
                            institutionId: institution.id,
                            studentId: graduate.studentId,
                            year: paymentYear,
                            error: correction && correction.reason ||
                                (shouldReactivate ? 'Graduate tuition reactivation failed.' : 'Graduate tuition reversal failed.'),
                            rolledBack: correction && correction.rolledBack === true,
                            rollbackErrors: correction && correction.rollbackErrors || [],
                            partial: correction && correction.partial === true
                        });
                        if (correction && (correction.partial === true ||
                            (correction.rollbackErrors && correction.rollbackErrors.length))) {
                            results.persistenceBlocked = true;
                        }
                    }
                }
            }
        }
    }

    function _uniqueTouchedStudents(results) {
        var ids = {};
        for (var i = 0; i < results.skillGains.length; i++) {
            ids[results.skillGains[i].studentId] = true;
        }
        for (var i = 0; i < results.readyForGraduation.length; i++) {
            ids[results.readyForGraduation[i].studentId] = true;
        }
        for (var i = 0; i < results.withdrawals.length; i++) {
            ids[results.withdrawals[i].studentId] = true;
        }
        for (var i = 0; i < results.graduations.length; i++) {
            ids[results.graduations[i].studentId] = true;
        }
        if (results._evaluatedStudentIds) {
            for (var sid in results._evaluatedStudentIds) {
                if (Object.prototype.hasOwnProperty.call(results._evaluatedStudentIds, sid)) {
                    ids[sid] = true;
                }
            }
        }
        return Object.keys(ids);
    }

    // =========================================================================
    // 6. EXPORTS
    // =========================================================================

    window.EducationAnnual = {
        processAnnualEducation: processAnnualEducation,
        processAnnualInstitution: processAnnualInstitution,
        getStudentsReadyForGraduation: getStudentsReadyForGraduation
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.EducationAnnual;
    }
})();
