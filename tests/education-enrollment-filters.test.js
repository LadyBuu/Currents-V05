'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('school enrolment defaults to exact location and age range, with all-location and all-age overrides', () => {
    const characters = [
        { id: 'child-in-town', name: 'Town Child', birthYear: 90, currentPlaceId: 'town' },
        { id: 'child-in-village', name: 'Village Child', birthYear: 90, currentPlaceId: 'village' },
        { id: 'child-outside', name: 'Outside Child', birthYear: 90, currentPlaceId: 'other-town' },
        { id: 'adult-in-village', name: 'Adult', birthYear: 60, currentPlaceId: 'village' },
        { id: 'deceased-in-village', name: 'Deceased', birthYear: 90, currentPlaceId: 'village', isDeceased: true }
    ];

    const window = {
        EducationRules: {
            isLiterateAtLevel: level => level >= 30,
            getEducationLevelForLiteracy: level => level >= 30 ? 'basic' : 'illiterate'
        },
        EducationState: {
            getAllInstitutions: () => [{
                id: 'school',
                students: [{ studentId: 'already-enrolled' }]
            }]
        },
        getCharacters: () => characters,
        getCharacterById: id => characters.find(character => character.id === id) || null,
        getPlaceById: id => ({ id, displayName: id }),
        getCurrentPlace: character => ({ id: character.currentPlaceId }),
        calculateAge: birthYear => 100 - birthYear
    };

    const context = {
        window,
        module: { exports: {} },
        console
    };
    const source = fs.readFileSync(
        path.join(__dirname, '..', 'js/education/education-queries.js'),
        'utf8'
    );
    vm.runInNewContext(source, context, {
        filename: 'education-queries.js'
    });

    const eligible = window.EducationQueries.getEligibleStudents(
        'town', 5, 25, 'school'
    );
    assert.deepEqual(
        eligible.map(student => student.characterId).sort(),
        ['child-in-town']
    );

    const allLocations = window.EducationQueries.getEligibleStudents(
        'town', 5, 25, 'school', { includeAllLocations: true }
    );
    assert.deepEqual(
        allLocations.map(student => student.characterId).sort(),
        ['child-in-town', 'child-in-village']
    );

    const allLocationsAndAges = window.EducationQueries.getEligibleStudents(
        'town', 5, 25, 'school', {
            includeAllLocations: true,
            allAges: true
        }
    );
    assert.deepEqual(
        allLocationsAndAges.map(student => student.characterId).sort(),
        ['adult-in-village', 'child-in-town', 'child-in-village']
    );
    assert.equal(
        allLocations.find(student => student.characterId === 'child-in-village').locationName,
        'village'
    );
});
