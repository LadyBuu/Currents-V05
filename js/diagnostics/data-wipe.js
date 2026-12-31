(function () {
    'use strict';

    var CONFIG = [
        {
            id: 'locations', label: 'Locations', description: 'Removes every place record and its live settlement record. Location types and historical records that refer to locations are retained.',
            phrase: 'DELETE LOCATIONS', fields: { places: 'array' }
        },
        {
            id: 'settlements', label: 'Settlements', description: 'Removes the complete settlement data map. Places and location types remain.',
            phrase: 'DELETE SETTLEMENTS', fields: { settlementData: 'object' }
        },
        {
            id: 'governments', label: 'Governments', description: 'Removes government departments, legacy government records and government history. Government type definitions remain.',
            phrase: 'DELETE GOVERNMENTS', fields: { governmentDepartments: 'array', governments: 'array', governmentHistory: 'array' }
        },
        {
            id: 'households', label: 'Households', description: 'Removes households, positions and assignments; clears live character and residence links and releases household-owned enterprises. Household-owned private schools must be reassigned and unresolved vendettas must be resolved first.',
            phrase: 'DELETE HOUSEHOLDS', fields: { households: 'array', householdPositions: 'array', householdAssignments: 'array' }
        },
        {
            id: 'residences', label: 'Residences', description: 'Removes all residence records. Household records are retained.',
            phrase: 'DELETE RESIDENCES', fields: { residences: 'array' }
        },
        {
            id: 'roles', label: 'Roles', description: 'Removes role records and live profession/taught-role links. Role category definitions are retained.',
            phrase: 'DELETE ROLES', fields: { roles: 'array' }
        },
        {
            id: 'characters', label: 'Characters', description: 'Removes characters and live character links in households, education, industry, government and relationships. Historical graduate, headmaster, event, crime and vendetta records are retained. Character-owned private schools must be reassigned first.',
            phrase: 'DELETE CHARACTERS', fields: {
                characters: 'array', relationships: 'array', parentChildEdges: 'array',
                pregnancyRecords: 'array', surrogacyArrangements: 'array',
                adoptionRecords: 'array', subjectProgress: 'object'
            },
            clearRelationshipState: true
        },
        {
            id: 'cultures', label: 'Cultures', description: 'Removes culture records, culture-to-location associations and culture-owned name lists.',
            phrase: 'DELETE CULTURES', fields: { cultures: 'array', cultureLocationAssociations: 'array' }
        },
        {
            id: 'religions', label: 'Religions', description: 'Removes religions and their places of worship.',
            phrase: 'DELETE RELIGIONS', fields: { religions: 'array', placesOfWorship: 'array' }
        },
        {
            id: 'ranks', label: 'Ranks', description: 'Removes rank records and rank inheritance rules.',
            phrase: 'DELETE RANKS', fields: { ranks: 'array', rankInheritanceRules: 'object' }
        },
        {
            id: 'schools', label: 'Schools', description: 'Removes educational institution records and character institution-keyed education links. Educational subject definitions and subject progress are retained.',
            phrase: 'DELETE SCHOOLS', fields: { educationalInstitutions: 'array' }
        },
        {
            id: 'industries', label: 'Industries', description: 'Removes enterprise records and household enterprise associations. Enterprise type definitions are retained.',
            phrase: 'DELETE INDUSTRIES', fields: { enterprises: 'array' }
        }
    ];

    // Explicit policy for data intentionally retained by each destructive operation.
    // These are not assertions that every cross-domain reference is valid; they
    // distinguish reusable definitions from historical snapshots and live links.
    var RETAINED_FIELD_POLICY = {
        locations: [
            'location types: reusable definitions',
            'settlementData entries: live records keyed by deleted place IDs are removed',
            'historical event, crime, vendetta and disaster records: retained as provenance'
        ],
        settlements: ['places and location types: reusable records/definitions'],
        governments: ['government type definitions: reusable definitions'],
        roles: ['role category definitions: reusable definitions'],
        characters: [
            'events, crimes, vendettas, graduate and headmaster history: historical records retained; live character links are cleared'
        ],
        schools: ['educational subject definitions: reusable definitions', 'subject progress: retained records', 'character education maps keyed by institution ID: cleared'],
        industries: ['enterprise type definitions: reusable definitions']
    };

    var currentConfig = null;
    var backupButton = null;
    var masterReady = false;
    var grid = document.getElementById('wipeGrid');
    var modal = document.getElementById('wipeModal');
    var input = document.getElementById('wipeConfirmInput');
    var confirmButton = document.getElementById('wipeConfirm');
    var status = document.getElementById('diagnosticsStatus');

    function clone(value) {
        return JSON.parse(JSON.stringify(value));
    }

    function householdReferenceCounts(data) {
        var counts = {
            characters: 0,
            residenceUnits: 0,
            enterpriseOwners: 0,
            educationOwners: 0
        };

        if (Array.isArray(data.characters)) {
            data.characters.forEach(function (character) {
                if (!character || typeof character !== 'object') return;
                var hasCurrent = !!(character.household || character.householdId);
                var hasOpenHistory = Array.isArray(character.householdHistory) &&
                    character.householdHistory.some(function (entry) {
                        return entry && typeof entry === 'object' &&
                            !!entry.householdId && !entry.leftYear;
                    });
                if (hasCurrent || hasOpenHistory) counts.characters++;
            });
        }

        if (Array.isArray(data.residences)) {
            data.residences.forEach(function (residence) {
                if (!residence || !Array.isArray(residence.units)) return;
                residence.units.forEach(function (unit) {
                    if (unit && typeof unit === 'object' && (unit.householdId || unit.isVacant === false)) {
                        counts.residenceUnits++;
                    }
                });
            });
        }

        if (Array.isArray(data.enterprises)) {
            data.enterprises.forEach(function (enterprise) {
                if (enterprise && enterprise.ownerType === 'household') {
                    counts.enterpriseOwners++;
                }
            });
        }

        if (Array.isArray(data.educationalInstitutions)) {
            data.educationalInstitutions.forEach(function (institution) {
                if (institution && institution.ownerType === 'household') {
                    counts.educationOwners++;
                }
            });
        }

        return counts;
    }

    function householdWipeYear(data) {
        var year = Number(data.currentYear);
        if (!Number.isInteger(year) || year < 1) {
            year = typeof window.getCurrentYear === 'function'
                ? Number(window.getCurrentYear()) : NaN;
        }
        if (!Number.isInteger(year) || year < 1) {
            throw new Error('Cannot clear household references because the current world year is invalid.');
        }
        return year;
    }

    function preflightCharacterWipe(data, deletedIds) {
        if (!Array.isArray(data.educationalInstitutions)) {
            throw new Error('Cannot safely wipe characters: educationalInstitutions is missing or malformed. Nothing was deleted.');
        }
        var ownedInstitutions = data.educationalInstitutions.filter(function (institution) {
            return institution && institution.ownerType === 'character';
        });
        if (ownedInstitutions.length) {
            var names = ownedInstitutions.slice(0, 3).map(function (institution) {
                return institution.name || institution.id || 'Unnamed institution';
            });
            throw new Error(
                'Character wipe blocked: ' + ownedInstitutions.length +
                ' educational institution(s) are privately owned by characters being deleted (' +
                names.join(', ') +
                '). Reassign or remove that ownership in Education before wiping characters.'
            );
        }
    }

    function preflightHouseholdWipe(data) {
        ['households', 'characters', 'residences', 'enterprises', 'educationalInstitutions']
            .forEach(function (field) {
                if (!Array.isArray(data[field])) {
                    throw new Error(
                        'Cannot wipe households safely: required collection "' +
                        field + '" is missing or malformed. Nothing was deleted.'
                    );
                }
            });

        if (data.vendettas != null && !Array.isArray(data.vendettas)) {
            throw new Error('Cannot safely wipe households: vendettas is malformed. Nothing was deleted.');
        }
        var householdIds = new Set(data.households.map(function(household) {
            return household && household.id;
        }).filter(Boolean));
        var unresolvedVendettas = (Array.isArray(data.vendettas) ? data.vendettas : []).filter(function(vendetta) {
            return vendetta && vendetta.status !== 'resolved' &&
                (householdIds.has(vendetta.householdAId) || householdIds.has(vendetta.householdBId));
        });
        if (unresolvedVendettas.length) {
            throw new Error(
                'Household wipe blocked: ' + unresolvedVendettas.length +
                ' unresolved vendetta(s) still depend on household records being deleted. ' +
                'Resolve or remove those vendettas in Crime before wiping households.'
            );
        }

        var ownedSchools = data.educationalInstitutions.filter(function (institution) {
            return institution && institution.ownerType === 'household';
        });
        if (ownedSchools.length) {
            var names = ownedSchools.slice(0, 3).map(function (institution) {
                return institution.name || institution.id || 'Unnamed institution';
            });
            throw new Error(
                'Household wipe blocked: ' + ownedSchools.length +
                ' educational institution(s) still have household ownership (' +
                names.join(', ') +
                '). Reassign or remove that ownership in Education before wiping households.'
            );
        }

        householdWipeYear(data);
    }

    function clearHouseholdReferences(data) {
        var year = householdWipeYear(data);
        var now = Date.now();

        // Character fields are the live reverse index. Historical membership
        // entries are retained, but any open period is closed at the wipe year.
        data.characters.forEach(function (character) {
            if (!character || typeof character !== 'object') return;

            if (character.householdHistory !== undefined &&
                character.householdHistory !== null &&
                !Array.isArray(character.householdHistory)) {
                throw new Error(
                    'Cannot clear household references: Character ' +
                    (character.id || '(unknown)') +
                    ' has a malformed householdHistory collection.'
                );
            }

            // This is a full household-data wipe, not a household departure.
            // Retaining householdHistory would leave deleted household IDs
            // embedded in character records, which can be mistaken for live
            // links by downstream code and audits.
            character.householdHistory = [];
            character.household = '';
            character.householdId = '';
        });

        // Residence occupancy is a live reverse reference. Keep the
        // residence and its historical association records, close active
        // associations, and leave non-demolished units vacant.
        data.residences.forEach(function (residence) {
            if (!residence || typeof residence !== 'object') return;
            if (residence.units !== undefined && !Array.isArray(residence.units)) {
                throw new Error(
                    'Cannot clear household references: Residence ' +
                    (residence.id || '(unknown)') + ' has malformed units.'
                );
            }
            if (!Array.isArray(residence.units)) return;

            residence.units.forEach(function (unit) {
                if (!unit || typeof unit !== 'object') return;
                var householdId = unit.householdId || null;
                var needsVacating = !!householdId || unit.isVacant === false;
                if (!needsVacating) return;

                var householdName = unit.householdName || 'Unknown';
                var unitNumber = unit.unitNumber;

                if (unit.associationHistory !== undefined &&
                    unit.associationHistory !== null &&
                    !Array.isArray(unit.associationHistory)) {
                    throw new Error('Residence unit ' + unitNumber +
                        ' has malformed associationHistory.');
                }
                if (Array.isArray(unit.associationHistory) && householdId) {
                    unit.associationHistory.forEach(function (entry) {
                        if (entry && entry.householdId === householdId &&
                            !entry.endedYear) {
                            entry.endedYear = year;
                            entry.reason = 'Household data wiped';
                            entry.timestamp = now;
                        }
                    });
                }

                if (residence.associationHistory !== undefined &&
                    residence.associationHistory !== null &&
                    !Array.isArray(residence.associationHistory)) {
                    throw new Error('Residence ' + (residence.id || '(unknown)') +
                        ' has malformed associationHistory.');
                }
                if (Array.isArray(residence.associationHistory) && householdId) {
                    residence.associationHistory.forEach(function (entry) {
                        if (entry && entry.householdId === householdId &&
                            entry.unitNumber === unitNumber && !entry.endedYear) {
                            entry.endedYear = year;
                            entry.reason = 'Household data wiped';
                            entry.timestamp = now;
                        }
                    });
                }

                unit.householdId = null;
                unit.householdName = null;

                if (!unit.isDemolished) {
                    unit.isVacant = true;
                    unit.assignedYear = null;
                    unit.vacantYear = year;

                    ['vacancyHistory', 'history', 'timeline'].forEach(function (field) {
                        if (residence[field] !== undefined && residence[field] !== null &&
                            !Array.isArray(residence[field])) {
                            throw new Error('Residence ' + (residence.id || '(unknown)') +
                                ' has malformed ' + field + '.');
                        }
                    });
                    if (!Array.isArray(residence.vacancyHistory)) {
                        residence.vacancyHistory = [];
                    }
                    residence.vacancyHistory.push({
                        startedVacantYear: year,
                        reason: 'Household data wiped: Unit ' + unitNumber,
                        endedVacantYear: null,
                        endedByHouseholdId: null,
                        endedByHouseholdName: null,
                        affectedHouseholds: householdId ? [{
                            householdId: householdId,
                            householdName: householdName,
                            unitNumber: unitNumber
                        }] : []
                    });

                    if (!Array.isArray(residence.history)) residence.history = [];
                    residence.history.push({
                        year: year,
                        action: 'unit_vacated',
                        details: 'Vacated Unit ' + unitNumber + ' (' +
                            householdName + '): Household data wiped',
                        actorId: null,
                        timestamp: now
                    });
                    if (residence.history.length > 500) {
                        residence.history = residence.history.slice(-500);
                    }

                    if (!Array.isArray(residence.timeline)) residence.timeline = [];
                    residence.timeline.push({
                        year: year,
                        type: 'unit_vacated',
                        details: 'Vacated Unit ' + unitNumber + ' (' +
                            householdName + '): Household data wiped',
                        householdName: householdName,
                        unitNumber: unitNumber,
                        timestamp: now
                    });
                    if (residence.timeline.length > 500) {
                        residence.timeline = residence.timeline.slice(-500);
                    }
                }

                residence.lastUpdated = year;
            });
        });

        // Enterprise ownership is authoritative on the enterprise record.
        // Unown household-owned enterprises rather than deleting the
        // enterprises themselves. Private, unowned enterprises are valid.
        data.enterprises.forEach(function (enterprise) {
            if (!enterprise || enterprise.ownerType !== 'household') return;
            enterprise.ownershipType = 'private';
            enterprise.ownerType = 'none';
            enterprise.ownerId = null;
            enterprise.updatedAt = now;
        });
    }

    function getData() {
        if (!window.masterData || !window.masterData.data) throw new Error('Master data has not been initialized.');
        return window.masterData.data;
    }

    function countFor(config) {
        var data = getData(), total = 0;
        Object.keys(config.fields).forEach(function (field) {
            var value = data[field];
            if (Array.isArray(value)) total += value.length;
            else if (value && typeof value === 'object') total += Object.keys(value).length;
        });
        if (config.id === 'households') {
            var refs = householdReferenceCounts(data);
            total += refs.characters + refs.residenceUnits +
                refs.enterpriseOwners + refs.educationOwners;
        }
        return total;
    }

    function scopeSummary(config) {
        var summary = Object.keys(config.fields).map(function (field) {
            var value = getData()[field];
            var count = Array.isArray(value) ? value.length
                : (value && typeof value === 'object' ? Object.keys(value).length : 0);
            return field + ': ' + count;
        });
        if (config.id === 'households') {
            var refs = householdReferenceCounts(getData());
            summary.push('character links: ' + refs.characters);
            summary.push('occupied residence units: ' + refs.residenceUnits);
            summary.push('enterprise owners to release: ' + refs.enterpriseOwners);
            summary.push('household-owned schools: ' + refs.educationOwners);
        }
        var retainedPolicy = RETAINED_FIELD_POLICY[config.id];
        if (retainedPolicy && retainedPolicy.length) {
            summary.push('Retained dependency policy: ' + retainedPolicy.join('; '));
        }
        return summary.join(' · ');
    }

    function render() {
        if (!masterReady) return;
        grid.innerHTML = CONFIG.map(function (config) {
            var count = countFor(config);
            return '<article class="wipe-card" data-wipe-card="' + config.id + '">' +
                '<h2>' + escapeHtml(config.label) + '</h2>' +
                '<p>' + escapeHtml(config.description) + '</p>' +
                '<div class="wipe-meta"><span>Records / links in scope</span><span class="wipe-count">' + count + '</span></div>' +
                '<button class="wipe-button" type="button" data-wipe="' + config.id + '"' + (count === 0 ? ' disabled' : '') + '>Delete all ' + escapeHtml(config.label.toLowerCase()) + '</button>' +
                '</article>';
        }).join('') +
            '<article class="wipe-card wipe-card--project-reset" data-wipe-card="project-reset">' +
                '<h2>Start a new project</h2>' +
                '<p>Replaces the entire current world with a fresh, empty default project. This clears every domain, relationship, name list, custom definition and current-year setting. It does not delete the application or its built-in code.</p>' +
                '<div class="wipe-meta"><span>Entire project</span><span class="wipe-count">ALL DATA</span></div>' +
                '<button class="wipe-button" type="button" data-wipe="project-reset">Wipe all data and start new project</button>' +
            '</article>';
    }

    function escapeHtml(value) {
        return String(value).replace(/[&<>"']/g, function (ch) {
            return ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[ch];
        });
    }

    function openConfirm(config) {
        currentConfig = config;
        document.getElementById('wipeModalTitle').textContent = 'Delete all ' + config.label.toLowerCase() + '?';
        var modalDescription = config.id === 'project-reset'
            ? 'This replaces the entire saved world with the application’s default empty project. Characters, places, cultures, country and culture name lists, relationships, finances, history, custom definitions and the current world year are all reset. This cannot be undone. Export a full backup first if there is anything you may want later.'
            : (config.id === 'households'
            ? 'This permanently deletes household records and clears character household membership history and live cross-domain links. Residence association and vacancy history are retained. The wipe is blocked if a school is still household-owned or an unresolved vendetta still depends on a household.'
            : (config.id === 'characters'
                ? 'This removes all characters and clears live household, education, industry, government and relationship links. Graduate/headmaster history and historical event records remain. The wipe is blocked if a private school is character-owned.'
                : 'This will permanently remove ' + countFor(config) + ' record(s) across the collections listed below. This action cannot be undone.'));
        document.getElementById('wipeModalDescription').textContent = modalDescription;
        document.getElementById('wipeModalScope').textContent = scopeSummary(config);
        document.getElementById('wipePhrase').textContent = config.phrase;
        input.value = '';
        confirmButton.disabled = true;
        if (backupButton) backupButton.textContent = 'Export backup first';
        modal.classList.add('is-open');
        input.focus();
    }

    function closeConfirm() {
        modal.classList.remove('is-open');
        currentConfig = null;
        input.value = '';
    }

    function validateWipeResult(config, data, deletedIds) {
        Object.keys(config.fields).forEach(function (field) {
            var value = data[field];
            var remaining = Array.isArray(value) ? value.length
                : (value && typeof value === 'object' ? Object.keys(value).length : 0);
            if (remaining !== 0) {
                throw new Error('Post-wipe validation failed: ' + field +
                    ' still contains ' + remaining + ' item(s).');
            }
        });

        if (config.id === 'households') {
            var refs = householdReferenceCounts(data);
            if (refs.characters || refs.residenceUnits || refs.enterpriseOwners || refs.educationOwners) {
                throw new Error('Post-wipe validation failed: household references remain (' +
                    'characters ' + refs.characters + ', residence units ' + refs.residenceUnits +
                    ', enterprise owners ' + refs.enterpriseOwners + ', household-owned schools ' +
                    refs.educationOwners + ').');
            }
        }

        var remainingReferences = findRemainingWipedReferences(data, config.id, deletedIds);
        if (remainingReferences.length) {
            throw new Error('Post-wipe validation failed: ' +
                remainingReferences.length + ' recognised live reference(s) still point to deleted records. First: ' +
                remainingReferences.slice(0, 5).join(', '));
        }
    }

    function referenceKeysFor(configId) {
        var keys = {
            households: /household(id)?$/i,
            characters: /(character|person|perpetrator|victim|killer|master|apprentice|adoptee|adopter|pregnant|surrogate)Id$/i,
            locations: /(place|location|parentPlace|settlementLocation)(id)?$/i,
            settlements: /settlement(id)?$/i,
            governments: /(government|department|leader)(id)?$/i,
            residences: /(residence|unit)(id)?$/i,
            roles: /(role|profession)(id)?$/i,
            cultures: /culture(id)?$/i,
            religions: /(religion|worship)(id)?$/i,
            ranks: /rank(id)?$/i,
            schools: /(school|institution)(id)?$/i,
            industries: /(enterprise|industry)(id)?$/i
        };
        return keys[configId];
    }

    function referenceArrayKeyFor(configId) {
        var keys = {
            households: /households?(?:Ids?)?$/i,
            characters: /(characters?|persons?|people|children?|perpetrators?|victims?|masters?|apprentices?|friends?|members?)(?:Ids?)?$/i,
            locations: /(places?|locations?|parentPlaces?|settlementLocations?)(?:Ids?)?$/i,
            settlements: /settlements?(?:Ids?)?$/i,
            governments: /(governments?|departments?|leaders?)(?:Ids?)?$/i,
            residences: /(residences?|units?)Ids?$/i,
            roles: /roles?Ids?$/i,
            cultures: /cultures?Ids?$/i,
            religions: /(religions?|worships?)(?:Ids?)?$/i,
            ranks: /(?:allowed)?ranks?Ids?$/i,
            schools: /(schools?|institutions?)(?:Ids?)?$/i,
            industries: /(enterprises?|industries?)(?:Ids?)?$/i
        };
        return keys[configId];
    }

    // Historical records keep their historical IDs as provenance. A deleted
    // live entity may no longer resolve, but rewriting an event/crime/vendetta
    // snapshot would erase who or where the record originally described.
    function isHistoricalReferenceContainer(key) {
        return /history|timeline|events?|crimes?|vendettas?|incidents?|disasters?|snapshots?/i.test(key || '');
    }

    // Clear matching typed references in live records. Historical containers
    // are intentionally excluded: preserve their IDs and snapshot prose as
    // provenance even when the referenced live record is deleted. Scalar
    // references become null; typed reference arrays lose only matching IDs.
    function clearReferencesToWipedRecords(data, configId, deletedIds) {
        if (!deletedIds.size && configId !== 'characters') return;
        if (configId === 'locations' && data.settlementData &&
            typeof data.settlementData === 'object' &&
            !Array.isArray(data.settlementData)) {
            // Settlement records are keyed by their owning location ID. They
            // are live location-owned records, not historical snapshots.
            deletedIds.forEach(function (locationId) {
                delete data.settlementData[locationId];
            });
        }
        if (configId === 'cultures' && data.nameLists &&
            typeof data.nameLists === 'object' && !Array.isArray(data.nameLists)) {
            // NameLists are keyed by culture ID and are owned by that culture.
            deletedIds.forEach(function (cultureId) {
                delete data.nameLists[cultureId];
            });
        }
        if (configId === 'roles' && Array.isArray(data.educationalInstitutions)) {
            // Education stores role IDs as bare strings in taughtRoles.
            data.educationalInstitutions.forEach(function (institution) {
                if (!institution || !Array.isArray(institution.taughtRoles)) return;
                institution.taughtRoles = institution.taughtRoles.filter(function (roleId) {
                    return !deletedIds.has(roleId);
                });
            });
        }
        if (configId === 'characters' && Array.isArray(data.households)) {
            // A character wipe removes every character, so no household member
            // row can remain valid, including rows that already had stale IDs.
            data.households.forEach(function (household) {
                if (household && Array.isArray(household.members)) household.members = [];
            });
        }
        if (configId === 'characters' && Array.isArray(data.educationalInstitutions)) {
            // Active Education rosters use domain-specific studentId and
            // teacherId fields. Graduates and headmasterHistory are retained
            // as historical records; only live assignments are removed.
            data.educationalInstitutions.forEach(function (institution) {
                if (!institution || typeof institution !== 'object') return;
                if (Array.isArray(institution.students)) institution.students = [];
                if (Array.isArray(institution.teachers)) institution.teachers = [];
                institution.headmaster = null;
            });
        }
        if (configId === 'characters' && Array.isArray(data.enterprises)) {
            // Industry stores worker IDs in a bare array and wage map, while
            // character ownership is discriminated by ownerType + ownerId.
            data.enterprises.forEach(function (enterprise) {
                if (!enterprise || typeof enterprise !== 'object') return;
                if (enterprise.ownerType === 'character') {
                    var previousOwnerId = enterprise.ownerId || null;
                    enterprise.ownerType = 'none';
                    enterprise.ownerId = null;
                    if (!Array.isArray(enterprise.history)) enterprise.history = [];
                    var ownerChange = {
                        type: 'owner_changed',
                        previousOwnerType: 'character',
                        previousOwnerId: previousOwnerId,
                        newOwnerType: 'none',
                        newOwnerId: null,
                        newOwnerName: null,
                        reason: 'Owner character removed by character data wipe',
                        timestamp: Date.now()
                    };
                    if (typeof data.currentYear === 'number' && Number.isFinite(data.currentYear)) {
                        ownerChange.year = data.currentYear;
                    }
                    enterprise.history.push(ownerChange);
                }
                if (Array.isArray(enterprise.workerList)) enterprise.workerList = [];
                if (enterprise.workerWages && typeof enterprise.workerWages === 'object' &&
                    !Array.isArray(enterprise.workerWages)) {
                    Object.keys(enterprise.workerWages).forEach(function (characterId) {
                        delete enterprise.workerWages[characterId];
                    });
                }
            });
        }
        var referenceKey = referenceKeysFor(configId);
        var referenceArrayKey = referenceArrayKeyFor(configId);
        if (!referenceKey || !referenceArrayKey) return;

        function visit(value, key) {
            if (!value || typeof value !== 'object') return;
            if (isHistoricalReferenceContainer(key)) return;
            if (configId === 'schools' && key === 'education' &&
                !Array.isArray(value) && value && typeof value === 'object') {
                // Character education is keyed by institution ID rather than
                // storing institutionId on each value.
                Object.keys(value).forEach(function (institutionId) {
                    if (deletedIds.has(institutionId)) delete value[institutionId];
                    else visit(value[institutionId], '');
                });
                return;
            }
            if (Array.isArray(value)) {
                if (configId === 'characters' && referenceArrayKey.test(key || '')) {
                    // This operation removes every character, not a selected
                    // subset. Empty typed character-reference arrays entirely.
                    value.length = 0;
                } else if (configId === 'roles' && key === 'professions') {
                    // Character professions are structured records keyed by
                    // their own id, not a string array named roleIds.
                    for (var professionIndex = value.length - 1; professionIndex >= 0; professionIndex--) {
                        var profession = value[professionIndex];
                        if (profession && typeof profession === 'object' &&
                            deletedIds.has(profession.id)) {
                            value.splice(professionIndex, 1);
                        } else {
                            visit(profession, '');
                        }
                    }
                } else if (referenceArrayKey.test(key || '')) {
                    for (var i = value.length - 1; i >= 0; i--) {
                        if (deletedIds.has(value[i])) value.splice(i, 1);
                        else visit(value[i], '');
                    }
                } else {
                    value.forEach(function (item) { visit(item, ''); });
                }
                return;
            }
            Object.keys(value).forEach(function (childKey) {
                if (isHistoricalReferenceContainer(childKey)) return;
                var child = value[childKey];
                if (referenceKey.test(childKey) &&
                    (configId === 'characters'
                        ? child !== null && child !== undefined && child !== ''
                        : deletedIds.has(child))) {
                    value[childKey] = null;
                } else {
                    visit(child, childKey);
                }
            });
        }
        Object.keys(data).forEach(function (field) {
            if (configId === 'households' &&
                (field === 'households' || field === 'householdPositions' ||
                 field === 'householdAssignments')) return;
            visit(data[field], field);
        });
    }

    // Verify that every reference recognised by the current field-name
    // policy was removed. This validates the classifier's coverage, not
    // arbitrary domain-specific references whose field names are not listed.
    function findRemainingWipedReferences(data, configId, deletedIds) {
        if (!deletedIds.size && configId !== 'characters') return [];
        var remaining = [];
        if (configId === 'locations' && data.settlementData &&
            typeof data.settlementData === 'object' &&
            !Array.isArray(data.settlementData)) {
            deletedIds.forEach(function (locationId) {
                if (Object.prototype.hasOwnProperty.call(data.settlementData, locationId)) {
                    remaining.push('settlementData[' + locationId + ']');
                }
            });
        }
        if (configId === 'cultures' && data.nameLists &&
            typeof data.nameLists === 'object' && !Array.isArray(data.nameLists)) {
            deletedIds.forEach(function (cultureId) {
                if (Object.prototype.hasOwnProperty.call(data.nameLists, cultureId)) {
                    remaining.push('nameLists[' + cultureId + ']');
                }
            });
        }
        if (configId === 'roles' && Array.isArray(data.educationalInstitutions)) {
            data.educationalInstitutions.forEach(function (institution, index) {
                if (!institution || !Array.isArray(institution.taughtRoles)) return;
                institution.taughtRoles.forEach(function (roleId, roleIndex) {
                    if (deletedIds.has(roleId)) {
                        remaining.push('educationalInstitutions[' + index + '].taughtRoles[' + roleIndex + ']');
                    }
                });
            });
        }
        if (configId === 'characters' && Array.isArray(data.households)) {
            data.households.forEach(function (household, index) {
                if (household && Array.isArray(household.members) && household.members.length) {
                    remaining.push('households[' + index + '].members');
                }
            });
        }
        if (configId === 'characters' && Array.isArray(data.educationalInstitutions)) {
            data.educationalInstitutions.forEach(function (institution, index) {
                if (!institution || typeof institution !== 'object') return;
                var base = 'educationalInstitutions[' + index + ']';
                if (Array.isArray(institution.students) && institution.students.length) {
                    remaining.push(base + '.students');
                }
                if (Array.isArray(institution.teachers) && institution.teachers.length) {
                    remaining.push(base + '.teachers');
                }
                if (institution.headmaster) remaining.push(base + '.headmaster');
            });
        }
        if (configId === 'characters' && Array.isArray(data.enterprises)) {
            data.enterprises.forEach(function (enterprise, index) {
                if (!enterprise || typeof enterprise !== 'object') return;
                var base = 'enterprises[' + index + ']';
                if (enterprise.ownerType === 'character') remaining.push(base + '.ownerId');
                if (Array.isArray(enterprise.workerList) && enterprise.workerList.length) {
                    remaining.push(base + '.workerList');
                }
                if (enterprise.workerWages && typeof enterprise.workerWages === 'object' &&
                    !Array.isArray(enterprise.workerWages) && Object.keys(enterprise.workerWages).length) {
                    remaining.push(base + '.workerWages');
                }
            });
        }
        var referenceKey = referenceKeysFor(configId);
        var referenceArrayKey = referenceArrayKeyFor(configId);
        if (!referenceKey || !referenceArrayKey) return [];
        function visit(value, key, path) {
            if (!value || typeof value !== 'object' ||
                isHistoricalReferenceContainer(key)) return;
            if (configId === 'schools' && key === 'education' &&
                !Array.isArray(value) && value && typeof value === 'object') {
                Object.keys(value).forEach(function (institutionId) {
                    var educationPath = path ? path + '.' + institutionId : institutionId;
                    if (deletedIds.has(institutionId)) remaining.push(educationPath);
                    else visit(value[institutionId], '', educationPath);
                });
                return;
            }
            if (Array.isArray(value)) {
                if (configId === 'characters' && referenceArrayKey.test(key || '')) {
                    if (value.length) remaining.push(path);
                } else if (configId === 'roles' && key === 'professions') {
                    value.forEach(function (profession, index) {
                        if (profession && typeof profession === 'object' &&
                            deletedIds.has(profession.id)) {
                            remaining.push(path + '[' + index + '].id');
                        } else {
                            visit(profession, '', path + '[' + index + ']');
                        }
                    });
                } else if (referenceArrayKey.test(key || '')) {
                    value.forEach(function (id, index) {
                        if (deletedIds.has(id)) remaining.push(path + '[' + index + ']');
                        else visit(id, '', path + '[' + index + ']');
                    });
                } else {
                    value.forEach(function (item, index) {
                        visit(item, '', path + '[' + index + ']');
                    });
                }
                return;
            }
            Object.keys(value).forEach(function (childKey) {
                if (isHistoricalReferenceContainer(childKey)) return;
                var child = value[childKey];
                var childPath = path ? path + '.' + childKey : childKey;
                if (referenceKey.test(childKey) &&
                    (configId === 'characters'
                        ? child !== null && child !== undefined && child !== ''
                        : deletedIds.has(child))) {
                    remaining.push(childPath);
                } else {
                    visit(child, childKey, childPath);
                }
            });
        }

        Object.keys(data).forEach(function (field) {
            if (configId === 'households' &&
                (field === 'households' || field === 'householdPositions' ||
                 field === 'householdAssignments')) return;
            visit(data[field], field, field);
        });
        return remaining;
    }

    function wipe(config) {
        if (config.id === 'project-reset') {
            if (typeof window.resetMasterData !== 'function') {
                throw new Error('The storage reset service is unavailable. Nothing was changed.');
            }
            var resetResult = window.resetMasterData();
            if (!resetResult || resetResult.ok !== true) {
                throw new Error('Project reset failed: ' + (resetResult && resetResult.error ? resetResult.error : 'unknown storage error'));
            }
            status.textContent = 'New project created. All world data has been reset to the default empty state.';
            return true;
        }
        var data = getData();
        var deletedIds = new Set();

        // Preflight and schema checks are read-only. Complete them before
        // taking the expensive whole-world snapshot or mutating any state.
        if (config.id === 'households') preflightHouseholdWipe(data);

        Object.keys(config.fields).forEach(function (field) {
            if (!Object.prototype.hasOwnProperty.call(data, field)) {
                throw new Error('Required data collection is missing: ' + field + '. Nothing was deleted.');
            }
            var expected = config.fields[field];
            if (expected === 'array' && !Array.isArray(data[field])) {
                throw new Error('Data collection ' + field + ' is not an array. Nothing was deleted.');
            }
            if (expected === 'object' && (!data[field] || typeof data[field] !== 'object' || Array.isArray(data[field]))) {
                throw new Error('Data collection ' + field + ' is not an object. Nothing was deleted.');
            }
            var records = data[field];
            if (Array.isArray(records)) {
                records.forEach(function (record) {
                    if (record && typeof record.id === 'string') deletedIds.add(record.id);
                });
            } else {
                Object.keys(records).forEach(function (id) { deletedIds.add(id); });
            }
        });

        if (config.id === 'characters') preflightCharacterWipe(data, deletedIds);

        // A wipe may mutate references in any nested collection, not merely
        // the collections named in CONFIG. Snapshot the complete canonical
        // world so every cross-domain mutation has the same rollback boundary.
        var dataSnapshot = clone(data);
        var relationshipSnapshot = null;
        var familySnapshot = null;

        if (config.clearRelationshipState && window.RelationshipState) {
            if (typeof window.RelationshipState.snapshot !== 'function' ||
                typeof window.RelationshipState.replaceAll !== 'function') {
                throw new Error('Cannot safely wipe characters: RelationshipState must support snapshot and replaceAll. Nothing was changed.');
            }
            relationshipSnapshot = window.RelationshipState.snapshot();
            if (!Array.isArray(relationshipSnapshot)) {
                throw new Error('Cannot safely wipe characters: RelationshipState returned an invalid snapshot. Nothing was changed.');
            }
        }
        if (config.id === 'characters' && window.FamilyState) {
            if (typeof window.FamilyState.snapshot !== 'function' ||
                typeof window.FamilyState.replaceAll !== 'function') {
                throw new Error('Cannot safely wipe characters: FamilyState must support snapshot and replaceAll. Nothing was changed.');
            }
            familySnapshot = window.FamilyState.snapshot();
            if (!Array.isArray(familySnapshot)) {
                throw new Error('Cannot safely wipe characters: FamilyState returned an invalid snapshot. Nothing was changed.');
            }
        }

        var mutationStarted = false;
        try {
            mutationStarted = true;
            Object.keys(config.fields).forEach(function (field) {
                data[field] = config.fields[field] === 'array' ? [] : {};
            });

            if (config.id === 'households') clearHouseholdReferences(data);
            clearReferencesToWipedRecords(data, config.id, deletedIds);

            // Closure-backed state must be cleared as part of the same
            // operation. RelationshipState is also pulled into the save blob
            // by storage.js, so clearing only masterData.data is insufficient.
            if (config.clearRelationshipState && window.RelationshipState) {
                window.RelationshipState.replaceAll([]);
            }
            if (config.id === 'characters' && window.FamilyState) {
                var familyCleared = window.FamilyState.replaceAll([]);
                if (familyCleared === false) {
                    throw new Error('FamilyState rejected the character wipe.');
                }
            }

            if (typeof window.invalidateAccessorCaches === 'function') {
                window.invalidateAccessorCaches();
            }
            validateWipeResult(config, data, deletedIds);
            if (typeof window.markDataDirty !== 'function' || typeof window.saveMasterData !== 'function') {
                throw new Error('Storage persistence functions are unavailable. No changes were saved.');
            }
            window.markDataDirty();
            if (window.saveMasterData() !== true) {
                throw new Error('The save failed.');
            }

            try {
                window.dispatchEvent(new CustomEvent('masterDataUpdated', {
                    detail: { source: 'diagnostics-data-wipe', wipeId: config.id }
                }));
            } catch (eventError) {
                console.warn('[diagnostics] Wipe saved, but update notification failed:', eventError);
            }

            if (config.id !== 'project-reset') status.textContent = config.label + ' wiped and saved successfully.';
            return true;
        } catch (error) {
            var rollbackErrors = [];

            // Restore the complete canonical object in place. Keeping the root
            // object identity matters because masterData.data is shared by
            // storage, accessors, and domain modules.
            try {
                Object.keys(data).forEach(function (field) {
                    if (!Object.prototype.hasOwnProperty.call(dataSnapshot, field)) {
                        delete data[field];
                    }
                });
                Object.keys(dataSnapshot).forEach(function (field) {
                    data[field] = dataSnapshot[field];
                });
            } catch (dataRestoreError) {
                rollbackErrors.push('canonical data: ' +
                    (dataRestoreError && dataRestoreError.message ? dataRestoreError.message : String(dataRestoreError)));
            }

            if (relationshipSnapshot && window.RelationshipState) {
                try {
                    window.RelationshipState.replaceAll(relationshipSnapshot);
                } catch (restoreRelationshipError) {
                    rollbackErrors.push('relationship state: ' +
                        (restoreRelationshipError && restoreRelationshipError.message ? restoreRelationshipError.message : String(restoreRelationshipError)));
                }
            }
            if (familySnapshot && window.FamilyState) {
                try {
                    if (window.FamilyState.replaceAll(familySnapshot) === false) {
                        throw new Error('FamilyState rejected its snapshot.');
                    }
                } catch (restoreFamilyError) {
                    rollbackErrors.push('family state: ' +
                        (restoreFamilyError && restoreFamilyError.message ? restoreFamilyError.message : String(restoreFamilyError)));
                }
            }
            if (typeof window.invalidateAccessorCaches === 'function') {
                try {
                    window.invalidateAccessorCaches();
                } catch (cacheRestoreError) {
                    rollbackErrors.push('accessor caches: ' +
                        (cacheRestoreError && cacheRestoreError.message ? cacheRestoreError.message : String(cacheRestoreError)));
                }
            }

            var memoryRestored = rollbackErrors.length === 0;
            var durableRollback = !mutationStarted;
            var rollbackError = null;

            // Never write a compensating save from a partially restored world.
            // If memory restoration is complete, make one explicit attempt to
            // persist the restored snapshot and report its result honestly.
            if (mutationStarted && memoryRestored &&
                typeof window.markDataDirty === 'function' &&
                typeof window.saveMasterData === 'function') {
                try {
                    window.markDataDirty();
                    durableRollback = window.saveMasterData() === true;
                    if (!durableRollback && typeof window.getLastSaveError === 'function') {
                        rollbackError = window.getLastSaveError();
                    }
                } catch (saveError) {
                    rollbackError = saveError;
                    durableRollback = false;
                }
            }

            var message = error && error.message ? error.message : String(error);
            if (!memoryRestored) {
                message += ' In-memory rollback is incomplete: ' + rollbackErrors.join('; ') +
                    '. No compensating save was attempted, to avoid persisting a partially restored world.';
            } else if (!durableRollback) {
                message += ' The complete pre-wipe state was restored in memory, but durable restoration could not be confirmed.';
                if (rollbackError && rollbackError.message) message += ' Storage error: ' + rollbackError.message;
            } else if (mutationStarted) {
                message += ' The complete pre-wipe state was restored in memory and its save was confirmed.';
            }
            throw new Error(message);
        }
    }

    grid.addEventListener('click', function (event) {
        var button = event.target.closest('[data-wipe]');
        if (!button || button.disabled) return;
        var config = button.dataset.wipe === 'project-reset'
            ? { id: 'project-reset', label: 'Entire project', phrase: 'START NEW PROJECT', fields: {} }
            : CONFIG.find(function (item) { return item.id === button.dataset.wipe; });
        if (config) openConfirm(config);
    });

    input.addEventListener('input', function () {
        confirmButton.disabled = !currentConfig || input.value.trim() !== currentConfig.phrase;
    });

    document.getElementById('wipeCancel').addEventListener('click', closeConfirm);
    confirmButton.addEventListener('click', function () {
        if (!currentConfig || input.value.trim() !== currentConfig.phrase) return;
        var config = currentConfig;
        confirmButton.disabled = true;
        try {
            wipe(config);
            closeConfirm();
            render();
        } catch (error) {
            status.textContent = 'Wipe failed: ' + (error && error.message ? error.message : String(error));
            console.error('[diagnostics] Data wipe failed:', error);
            confirmButton.disabled = false;
        }
    });

    modal.addEventListener('click', function (event) {
        if (event.target === modal) closeConfirm();
        if (event.target && event.target.id === 'wipeExport') {
            backupButton = event.target;
            document.getElementById('exportBtn').click();
            backupButton.textContent = 'Export requested';
        }
    });
    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && modal.classList.contains('is-open')) closeConfirm();
    });

    document.getElementById('refreshBtn').addEventListener('click', function () {
        var result = window.reloadMasterData(true);
        if (!result || result.ok !== true) {
            status.textContent = 'Refresh failed: ' + (result && result.error ? result.error : 'unknown error');
            return;
        }
        status.textContent = 'Data refreshed from browser storage.';
        syncYearField();
        render();
        announce('refresh');
    });

    document.getElementById('exportBtn').addEventListener('click', function () {
        try {
            var blob = new Blob([JSON.stringify(window.masterData, null, 2)], { type: 'application/json' });
            var url = URL.createObjectURL(blob);
            var anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = 'worldbuilder_world_' + new Date().toISOString().slice(0, 19).replace(/:/g, '-') + '.json';
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            // The browser does not expose a reliable completion signal for an
            // anchor-triggered download. Report the request, not a successful save.
            window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
            status.textContent = 'Backup download requested. Check your browser downloads to confirm it was saved.';
        } catch (error) {
            status.textContent = 'Export failed: ' + error.message;
        }
    });

    document.getElementById('importBtn').addEventListener('click', function () {
        window.importData(function (result) {
            if (!result || result.ok !== true) {
                var why = String(result && (result.message || result.error) || 'unknown error').split('; ');
                status.textContent = 'Import failed: ' + why.slice(0, 3).join('; ') +
                    (why.length > 3 ? ' (and ' + (why.length - 3) + ' more)' : '');
                return;
            }
            status.textContent = 'Data imported successfully.';
            syncYearField();
            render();
        });
    });

    document.getElementById('setYearBtn').addEventListener('click', function () {
        var year = Number(document.getElementById('yearInput').value);
        if (!Number.isInteger(year) || year < window.TIME_CONSTANTS.MIN_YEAR || year > window.TIME_CONSTANTS.MAX_YEAR) {
            status.textContent = 'Enter a valid world year (' + window.TIME_CONSTANTS.MIN_YEAR + '–' + window.TIME_CONSTANTS.MAX_YEAR + ').';
            return;
        }
        var data = getData();
        var previousYear = data.currentYear;

        function restorePreviousYear(reason) {
            data.currentYear = previousYear;
            if (typeof window.invalidateAccessorCaches === 'function') {
                try { window.invalidateAccessorCaches(); } catch (cacheError) {
                    reason += ' Cache restoration failed: ' +
                        (cacheError && cacheError.message ? cacheError.message : String(cacheError));
                }
            }

            var durable = false;
            var storageError = null;
            if (typeof window.markDataDirty === 'function' &&
                typeof window.saveMasterData === 'function') {
                try {
                    window.markDataDirty();
                    durable = window.saveMasterData() === true;
                    if (!durable && typeof window.getLastSaveError === 'function') {
                        storageError = window.getLastSaveError();
                    }
                } catch (rollbackSaveError) {
                    storageError = rollbackSaveError;
                }
            }

            status.textContent = reason + (durable
                ? ' The previous year was restored in memory and its save was confirmed.'
                : ' The previous year was restored in memory, but durable restoration could not be confirmed.' +
                    (storageError && storageError.message ? ' Storage error: ' + storageError.message : ''));
        }

        data.currentYear = year;
        try {
            if (typeof window.invalidateAccessorCaches === 'function') {
                window.invalidateAccessorCaches();
            }
            if (typeof window.markDataDirty !== 'function' ||
                typeof window.saveMasterData !== 'function') {
                throw new Error('Storage persistence functions are unavailable.');
            }
            window.markDataDirty();
            if (window.saveMasterData() !== true) {
                restorePreviousYear('Year change could not be saved.');
                return;
            }
        } catch (error) {
            restorePreviousYear('Year change failed: ' +
                (error && error.message ? error.message : String(error)) + '.');
            return;
        }
        status.textContent = 'Current year set to ' + year + '.';
        announce('year-change');
    });

    function syncYearField() {
        document.getElementById('yearInput').value = getData().currentYear;
    }

    // The audit panel re-runs on this event.
    function announce(source) {
        window.dispatchEvent(new CustomEvent('masterDataUpdated', { detail: { source: source } }));
    }


    function boot() {
        var result = window.initializeStorage();
        if (!result || result.ok !== true) {
            grid.innerHTML = '<div class="wipe-card"><h2>Storage unavailable</h2><p>' +
                escapeHtml(result && result.error ? result.error : 'Master data could not be loaded.') +
                '</p></div>';
            status.textContent = 'Data wipe actions are disabled until storage loads successfully.';
            return;
        }
        masterReady = true;
        document.getElementById('yearInput').value = getData().currentYear;
        render();
        // Kept for scripts that wait for start-up; nothing to tell the user yet.
        status.textContent = 'Loaded your world.';
    }

    boot();
})();