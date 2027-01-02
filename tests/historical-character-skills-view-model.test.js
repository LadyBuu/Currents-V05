'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function loadSkillsViewModels(snapshotYear, currentYear) {
    const calls = [];
    const professions = [
        { id: 'historical-profession', name: 'Historical craft', startYear: 1800, skillLevel: 98,
            primary: true, specs: ['Present-day specialisation'] },
        { id: 'future-profession', name: 'Future craft', startYear: 1920, skillLevel: 80,
            primary: false, specs: [] }
    ];
    const window = {
        CharacterState: { getLiveCharacterForMutation: () => ({ id: 'character' }) },
        CharacterQueries: {},
        CharacterCommands: {
            getAllSubjectProgress: () => { calls.push('subject-progress'); return [{ key: 'literacy', level: 95 }]; },
            isLiterate: () => { calls.push('literacy'); return true; },
            getProfessions: () => professions,
            getProfessionAtYear: (id, professionId, year) => {
                calls.push('profession:' + professionId + ':' + year);
                if (professionId === 'future-profession') return null;
                if (year === currentYear) {
                    return { profession: { primary: true, specs: ['Current projection'] }, skillLevel: 98 };
                }
                return {
                    profession: {
                        primary: false,
                        specs: [],
                        historicalPrimaryUnknown: true
                    },
                    skillLevel: null,
                    historicalSkillUnknown: true,
                    historicalPrimaryUnknown: true,
                    historicalSpecializationsUnknown: true
                };
            },
            getTraits: () => { calls.push('traits'); return ['present-day-trait']; }
        },
        FamilyQueries: {},
        ChildrenQueries: {},
        MortalityQueries: {},
        RomanceQueries: {},
        FriendshipQueries: {},
        AffairQueries: {},
        RelationshipUI: {},
        EducationQueries: {
            getStudentInstitutions: () => { calls.push('education'); return [{ institutionName: 'Current school' }]; }
        },
        EducationHistory: {
            getCharacterEducationHistory: () => { calls.push('education-history'); return []; }
        },
        ApprenticeshipQueries: {
            getApprenticeshipsByApprentice: () => { calls.push('apprenticeship'); return []; },
            getApprenticeshipsByMaster: () => []
        },
        escapeHtml: value => String(value),
        Icons: {},
        getCurrentYear: () => currentYear
    };
    const context = { window, module: { exports: {} }, console };
    vm.runInNewContext(
        fs.readFileSync(path.join(__dirname, '..', 'js', 'character', 'character-view-models.js'), 'utf8'),
        context
    );
    return { model: window.CharacterViewModels.buildSkillsModel('character', snapshotYear), calls };
}

test('historical Skills snapshots do not reuse present-day subject, literacy, trait, education or apprenticeship data', () => {
    const { model, calls } = loadSkillsViewModels(1900, 1925);

    assert.equal(model.historicalSnapshot, true);
    assert.equal(model.historicalProfessionsMayBeIncomplete, true);
    assert.equal(model.literacy, null);
    assert.equal(model.subjectProgress, null);
    assert.equal(model.traits, null);
    assert.equal(model.education, null);
    assert.deepEqual(Array.from(model.educationHistory), []);
    assert.equal(model.apprenticeship.available, false);
    assert.match(model.apprenticeship.reason, /selected-year/);
    assert.equal(calls.includes('subject-progress'), false, 'subject-progress is not read for historical snapshots');
    assert.equal(calls.includes('literacy'), false, 'literacy is not read for historical snapshots');
    assert.equal(calls.includes('traits'), false, 'traits is not read for historical snapshots');
    assert.equal(calls.includes('education'), false, 'education is not read for historical snapshots');
    assert.equal(calls.includes('education-history'), false, 'education-history is not read for historical snapshots');
    assert.equal(calls.includes('apprenticeship'), false, 'apprenticeship is not read for historical snapshots');
});

test('explicit-year Skills snapshots fail closed when the current year is unavailable', () => {
    const { model, calls } = loadSkillsViewModels(1900, null);

    assert.equal(model.historicalSnapshot, true);
    assert.equal(model.literacy, null);
    assert.equal(model.subjectProgress, null);
    assert.equal(model.traits, null);
    assert.equal(model.education, null);
    assert.equal(model.apprenticeship.available, false);
    assert.equal(calls.includes('subject-progress'), false);
    assert.equal(calls.includes('traits'), false);
});

test('historical profession projections do not fall back to current skill, primary or specialisations', () => {
    const { model } = loadSkillsViewModels(1900, 1925);

    assert.equal(model.professions.length, 1, 'future professions are excluded');
    const profession = model.professions[0];
    assert.equal(profession.skillLevel, null);
    assert.equal(profession.tierLabel, 'Unknown');
    assert.equal(profession.historicalSkillUnknown, true);
    assert.equal(profession.primary, false);
    assert.equal(profession.historicalPrimaryUnknown, true);
    assert.deepEqual(Array.from(profession.specs), []);
    assert.equal(profession.historicalSpecializationsUnknown, true);
});

test('current Skills snapshots retain current data and editing behaviour', () => {
    const { model, calls } = loadSkillsViewModels(1925, 1925);

    assert.equal(model.historicalSnapshot, false);
    assert.equal(model.literacy.isLiterate, true);
    assert.equal(model.literacy.literacyLevel, 95);
    assert.equal(model.subjectProgress.length, 1);
    assert.deepEqual(Array.from(model.traits), ['present-day-trait']);
    assert.equal(model.education.length, 1);
    assert.equal(model.professions[0].skillLevel, 98, 'current skill projection remains authoritative');
    assert.equal(model.apprenticeship.available, true);
    assert.ok(calls.includes('subject-progress'));
    assert.ok(calls.includes('literacy'));
    assert.ok(calls.includes('traits'));
    assert.ok(calls.includes('education'));
    assert.ok(calls.includes('apprenticeship'));
});
