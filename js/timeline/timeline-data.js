/**
 * timeline-data.js — read-only history of a world.
 *
 * LOCATION: js/timeline/timeline-data.js
 *
 * Takes plain saved data and answers two questions: "what happened?" and
 * "what was true about this person in year N?". No DOM and no writes, so it
 * also runs under Node for tests.
 *
 * Only dated facts are reported for past years. Where a value has no dated
 * history it is left out rather than copied back from today.
 */
(function (root) {
    'use strict';

    var ROMANCE = { casual_dating: true, one_night_stand: true, committed: true };
    var WORK_TIES = { apprenticeship: true, mastership: true, employment: true, guild_membership: true };

    var CATEGORIES = [
        ['life', 'Births & deaths'],
        ['romance', 'Romance'],
        ['family', 'Adoption & surrogacy'],
        ['social', 'Friends & rivals'],
        ['work', 'Work & training'],
        ['office', 'Office'],
        ['education', 'Education'],
        ['move', 'Moves'],
        ['disaster', 'Disasters'],
        ['crime', 'Crime']
    ];

    function isYear(value) {
        if (typeof value !== 'number' || !isFinite(value) || Math.floor(value) !== value) return false;
        if (typeof yearValidator === 'function') return yearValidator(value);
        return value >= -10000 && value <= 9999;
    }
    function list(value) { return Array.isArray(value) ? value : []; }
    function title(text) {
        return String(text || '').replace(/[_-]+/g, ' ').replace(/^./, function (c) { return c.toUpperCase(); });
    }
    // Both ends inclusive, matching the relationship and office queries.
    function covers(record, year) {
        return !(isYear(record.startYear) && record.startYear > year) &&
            !(isYear(record.endYear) && record.endYear < year);
    }
    // The last dated entry at or before the year, or null.
    function latest(entries, year) {
        var found = null;
        list(entries).forEach(function (entry) {
            if (entry && isYear(entry.year) && entry.year <= year && (!found || entry.year >= found.year)) found = entry;
        });
        return found;
    }

    function create(data, options) {
        data = data || {};
        options = options || {};
        var lifeState = options.lifeState || root.getCharacterLifeStateAtYear;
        var yearValidator = options.isValidYear || root.isValidYear;
        var facilityJobs = options.facilityJobs
            || (root.SettlementFeatureDefinitions || {}).getFacilityJobs
            || function () { return []; };

        function index(records) {
            var map = new Map();
            list(records).forEach(function (r) { if (r && r.id) map.set(r.id, r); });
            return map;
        }

        var characters = list(data.characters).filter(function (c) { return c && c.id && c.isDeleted !== true; });
        var people = index(characters);
        var places = index(data.places);
        var households = index(data.households);
        var religions = index(data.religions);
        var cultures = index(data.cultures);
        var ranks = index(data.ranks);
        var institutions = index(data.educationalInstitutions);
        var departments = list(data.governmentDepartments);

        function parentOf(place) { return place.parentId || place.parentPlaceId || null; }
        function fullName(id) {
            var c = people.get(id);
            if (!c) return 'Someone unknown';
            return [c.name, c.surname].filter(Boolean).join(' ') || c.displayName || 'Unnamed';
        }
        function placeName(id, fallback) {
            var place = places.get(id);
            return place ? (place.displayName || place.name || 'Unnamed place') : (fallback || 'an unknown place');
        }
        function placePath(id) {
            var out = [], seen = {};
            var place = places.get(id);
            while (place && !seen[place.id]) {
                seen[place.id] = true;
                out.push(place.displayName || place.name || 'Unnamed place');
                place = places.get(parentOf(place));
            }
            return out;
        }
        // A place and everything inside it.
        function placeAndInside(id) {
            var found = new Set([id]);
            var grew = true;
            while (grew) {
                grew = false;
                places.forEach(function (place) {
                    if (!found.has(place.id) && found.has(parentOf(place))) { found.add(place.id); grew = true; }
                });
            }
            return found;
        }

        // ------------------------------------------------------------ whereabouts

        // The household someone belonged to that year: dated membership first,
        // then the current member list.
        function householdAt(c, year) {
            var membership = null;
            list(c.householdHistory).forEach(function (h) {
                if (!h || (!isYear(h.joinedYear) && year !== data.currentYear) ||
                    (isYear(h.joinedYear) && h.joinedYear > year) || (isYear(h.leftYear) && h.leftYear <= year)) return;
                if (!membership || (h.joinedYear || 0) >= (membership.joinedYear || 0)) membership = h;
            });
            var id = membership && membership.householdId;
            var joined = membership && membership.joinedYear;
            var head = !!(membership && membership.isHead);
            households.forEach(function (h) {
                list(h.members).forEach(function (m) {
                    if (!m || m.characterId !== c.id) return;
                    if (!id && !list(c.householdHistory).length &&
                        (isYear(m.joinedYear) ? m.joinedYear <= year : year === data.currentYear)) {
                        id = h.id;
                        joined = m.joinedYear;
                    }
                    if (h.id === id && year === data.currentYear && m.isHead === true) head = true;
                });
            });
            var household = households.get(id);
            return household ? { household: household, joined: joined, head: head } : null;
        }

        function homesAt(c, year) {
            var membership = householdAt(c, year);
            var householdId = membership && membership.household.id;
            var homes = [];
            list(data.residences).forEach(function (residence) {
                list(residence && residence.occupancies).forEach(function (o) {
                    var mine = o && (o.occupantType === 'household' ? o.occupantId === householdId : o.occupantId === c.id);
                    // An undated current occupancy is not evidence of an earlier home.
                    if (!mine || (!isYear(o.startYear) && year !== data.currentYear) ||
                        (isYear(o.startYear) && o.startYear > year) || (isYear(o.endYear) && o.endYear <= year)) return;
                    homes.push({ name: residence.name || 'Unnamed residence', placeId: residence.locationId,
                        since: o.startYear });
                });
            });
            return homes;
        }

        // Everything that puts someone somewhere by that year. The latest wins.
        function clues(c, year) {
            var born = isYear(c.birthYear) ? c.birthYear : -Infinity;
            var found = [];
            list(c.moves).forEach(function (m) {
                if (!m || !isYear(m.year) || m.year > year || !(m.locationId || m.locationName)) return;
                found.push({ year: m.year, rank: 3, id: m.locationId || null, name: m.locationName,
                    how: m.isBirthMove ? 'Born there' : 'Moved there in ' + m.year });
            });
            homesAt(c, year).forEach(function (home) {
                if (!home.placeId) return;
                found.push({ year: isYear(home.since) ? home.since : born, rank: 2, id: home.placeId,
                    how: 'Lives in ' + home.name });
            });
            // A household's address has no history, so it only speaks for the present.
            var member = year === data.currentYear ? householdAt(c, year) : null;
            if (member && member.household.locationId) {
                found.push({ year: isYear(member.joined) ? member.joined : born, rank: 1,
                    id: member.household.locationId,
                    how: 'With the ' + (member.household.name || 'unnamed') + ' household' });
            }
            return found;
        }

        function edgeApplies(e, year) {
            if (!e || (isYear(e.startYear) && e.startYear > year)) return false;
            // Biological parentage is anchored by the child's birth. Other
            // undated current links cannot safely be projected backwards.
            if (!isYear(e.startYear) && year !== data.currentYear &&
                e.parentType && e.parentType !== 'biological') return false;
            if (isYear(e.endYear)) return e.endYear >= year;
            return !e.status || e.status === 'ongoing';
        }

        // Who was this child's parent in that year.
        function parentsOf(id, year) {
            return list(data.parentChildEdges).filter(function (e) {
                return e && e.childId === id && people.has(e.parentId) && edgeApplies(e, year);
            }).map(function (e) { return people.get(e.parentId); })
                .sort(function (a, b) { return (b.gender === 'female') - (a.gender === 'female'); });
        }

        var CHILDHOOD = 15;

        /** @returns {{id: ?string, name: string, how: string}|null} */
        function whereAt(id, year, seen) {
            var c = people.get(id);
            if (!c || (isYear(c.birthYear) && year < c.birthYear)) return null;
            var found = clues(c, year);
            if (year === data.currentYear && c.currentLocationId) {
                found.push({ year: year, rank: 4, id: c.currentLocationId, how: 'Current location' });
            }
            if (c.birthplaceId) {
                found.push({ year: isYear(c.birthYear) ? c.birthYear : -Infinity, rank: 0, id: c.birthplaceId,
                    how: 'Born there, no later move recorded' });
            }
            var settled = found.some(function (f) {
                return f.rank > 0 && !(isYear(c.birthYear) && f.year <= c.birthYear);
            });
            // A child with no record of their own went wherever the parents went.
            if (!settled && isYear(c.birthYear)) {
                var until = Math.min(year, c.birthYear + CHILDHOOD);
                people.forEach(function (parent) {
                    clues(parent, until).forEach(function (f) {
                        if (!(f.year > c.birthYear)) return;
                        var order = parentsOf(id, f.year).indexOf(parent);
                        if (order === -1) return;
                        found.push({ year: f.year, rank: 0.5 - order * 0.01, id: f.id, name: f.name,
                            how: 'Assumed to have moved with ' + fullName(parent.id) });
                    });
                });
            }
            if (!found.length) {
                seen = seen || new Set();
                seen.add(id);
                var borrowed = null;
                var then = isYear(c.birthYear) ? Math.min(year, c.birthYear + CHILDHOOD) : year;
                parentsOf(id, then).some(function (parent) {
                    if (seen.has(parent.id)) return false;
                    var at = whereAt(parent.id, then, seen);
                    if (at) borrowed = { id: at.id, name: at.name, how: 'Assumed from ' + fullName(parent.id) };
                    return !!at;
                });
                return borrowed;
            }
            found.sort(function (a, b) { return (b.year - a.year) || (b.rank - a.rank); });
            var best = found[0];
            return { id: best.id, name: placeName(best.id, best.name), how: best.how };
        }

        // Where an event happened, if its record does not say: recorded evidence
        // only. The assumptions in whereAt must not leak into history.
        function locationAt(characterId, year) {
            var c = people.get(characterId);
            if (!c) return null;
            var move = latest(c.moves, year);
            if (year === data.currentYear && c.currentLocationId) return c.currentLocationId;
            if (move) return move.locationId || null;
            return year === c.birthYear ? c.birthplaceId || null : null;
        }

        // ------------------------------------------------------------ events

        var cache = null;

        function collect() {
            var events = [];
            function add(id, year, category, type, text, characterIds, extra) {
                if (!isYear(year)) return;
                var ids = list(characterIds).filter(Boolean);
                var event = {
                    id: id, year: year, category: category, type: type, title: text,
                    description: (extra && extra.description) || '',
                    characterIds: ids,
                    locationId: (extra && extra.locationId) || (ids.length ? locationAt(ids[0], year) : null)
                };
                events.push(event);
            }

            characters.forEach(function (c) {
                var name = fullName(c.id);
                add('birth_' + c.id, c.birthYear, 'life', 'birth', name + ' was born', [c.id], {
                    locationId: c.birthplaceId,
                    description: places.has(c.birthplaceId) ? 'In ' + placeName(c.birthplaceId) : ''
                });

                var deaths = [];
                list(c.lifeEvents).forEach(function (e, i) {
                    if (!e || !isYear(e.year)) return;
                    if (e.type === 'death') {
                        deaths.push(e.year);
                        add('death_' + c.id + '_' + e.year + '_' + i, e.year, 'life', 'death', name + ' died', [c.id],
                            { description: 'Cause: ' + (e.deathCause || e.cause || 'Unknown') });
                    } else if (e.type === 'resurrection') {
                        add('resurrection_' + c.id + '_' + e.year + '_' + i, e.year, 'life', 'resurrection',
                            name + ' was resurrected', [c.id], { description: 'Returned to life' });
                    }
                });
                // Older records only carry the current death summary.
                if (c.isDeceased === true && deaths.indexOf(c.deathYear) === -1) {
                    add('death_' + c.id, c.deathYear, 'life', 'death', name + ' died', [c.id],
                        { description: 'Cause: ' + (c.deathCause || 'Unknown') });
                }

                list(c.moves).forEach(function (m, i) {
                    if (!m || m.isBirthMove) return;
                    add('move_' + c.id + '_' + i, m.year, 'move', 'move',
                        name + ' moved to ' + placeName(m.locationId, m.locationName), [c.id],
                        { locationId: m.locationId, description: m.note || '' });
                });

                list(c.professions).forEach(function (p) {
                    if (!p) return;
                    add('prof_' + c.id + '_' + p.id, p.startYear, 'work', 'profession',
                        name + ' took up ' + (p.name || 'a trade'), [c.id]);
                });
                list(c.employmentHistory).forEach(function (job, i) {
                    if (!job) return;
                    var role = job.roleName || 'a job';
                    var at = job.employerName ? ' for ' + job.employerName : '';
                    add('job_' + c.id + '_' + i, parseInt(job.startDate, 10), 'work', 'job',
                        name + ' started as ' + role + at, [c.id], { locationId: job.workLocationId });
                    add('jobend_' + c.id + '_' + i, parseInt(job.endDate, 10), 'work', 'job_end',
                        name + ' stopped working as ' + role + at, [c.id], { locationId: job.workLocationId });
                });
                facilityJobs(data, c.id).forEach(function (job, i) {
                    var role = job.title + ' at the ' + job.facility;
                    add('post_' + c.id + '_' + i, job.startYear, 'work', 'job',
                        name + ' started as ' + role, [c.id], { locationId: job.locationId });
                    add('postend_' + c.id + '_' + i, job.endYear, 'work', 'job_end',
                        name + ' stopped working as ' + role, [c.id], { locationId: job.locationId });
                });
                list(c.religionHistory).forEach(function (h, i) {
                    var to = religions.get(h && h.toReligionId);
                    var toName = (to && to.name) || (h && h.toReligionName);
                    if (!h || h.inherited) return;
                    add('faith_' + c.id + '_' + i, h.year, 'life', 'religion',
                        toName ? name + ' joined ' + toName : name + ' left their religion', [c.id]);
                });
                Object.keys(c.education || {}).forEach(function (institutionId) {
                    var record = c.education[institutionId] || {};
                    var school = (institutions.get(institutionId) || {}).name || 'a school';
                    var history = list(record.statusHistory);
                    if (!history.length) {
                        history = [
                            { status: 'enrolled', year: record.enrolledYear },
                            { status: 'graduated', year: record.graduatedYear },
                            { status: 'withdrawn', year: record.withdrawnYear }
                        ];
                    }
                    var verbs = { enrolled: ' enrolled at ', graduated: ' graduated from ', withdrawn: ' left ' };
                    history.forEach(function (h, i) {
                        if (!h || !verbs[h.status]) return;
                        add('edu_' + c.id + '_' + institutionId + '_' + i, Number(h.year) || null, 'education', h.status,
                            name + verbs[h.status] + school, [c.id]);
                    });
                });
            });

            list(data.relationships).forEach(function (r) {
                if (!r || r.status === 'declined' || r.status === 'proposed' || r.status === 'pending') return;
                var ids = [r.participantA, r.participantB];
                var a = fullName(ids[0]), b = fullName(ids[1]);
                var pair = a + ' and ' + b;
                var over = r.status === 'ended' || r.status === 'widowed';
                var married = list(r.attributes).indexOf('married') !== -1;
                if (ROMANCE[r.type]) {
                    var begun = r.type === 'one_night_stand' ? ' spent a night together'
                        : married ? ' married' : ' became a couple';
                    add('rel_start_' + r.id, r.startYear, 'romance', married ? 'marriage' : 'romance', pair + begun, ids);
                    if (over && r.type !== 'one_night_stand') {
                        add('rel_end_' + r.id, r.endYear, 'romance', 'relationship_end',
                            r.status === 'widowed' ? 'Death parted ' + pair : pair + ' split up', ids);
                    }
                } else if (r.type === 'friendship') {
                    add('rel_start_' + r.id, r.startYear, 'social', 'friendship', pair + ' became friends', ids);
                    if (over) add('rel_end_' + r.id, r.endYear, 'social', 'friendship_end', pair + ' stopped being friends', ids);
                } else if (r.type === 'rivalry' || r.type === 'enmity') {
                    var kind = r.type === 'enmity' ? 'enemies' : 'rivals';
                    add('rel_start_' + r.id, r.startYear, 'social', r.type, pair + ' became ' + kind, ids);
                    if (over) add('rel_end_' + r.id, r.endYear, 'social', r.type + '_end', pair + ' stopped being ' + kind, ids);
                } else if (r.type === 'apprenticeship') {
                    // participantA teaches participantB.
                    add('rel_start_' + r.id, r.startYear, 'work', 'apprenticeship', b + ' was apprenticed to ' + a, ids);
                    if (over) add('rel_end_' + r.id, r.endYear, 'work', 'apprenticeship_end', b + ' finished training under ' + a, ids);
                } else if (r.type === 'mastership') {
                    add('rel_start_' + r.id, r.startYear, 'work', 'mentorship', a + ' began mentoring ' + b, ids);
                }
            });

            list(data.adoptionRecords).forEach(function (r) {
                if (!r) return;
                var how = r.type === 'foster' ? ' was fostered by '
                    : r.type === 'guardianship' ? ' became the ward of ' : ' was adopted by ';
                add('adopt_' + r.id, r.year, 'family', 'adoption', fullName(r.childId) + how + fullName(r.adopterId),
                    [r.childId, r.adopterId]);
            });
            list(data.surrogacyArrangements).forEach(function (r) {
                if (!r) return;
                add('surr_' + r.id, r.arrangementYear, 'family', 'surrogacy',
                    fullName(r.surrogateId) + ' agreed to carry a child for ' + fullName(r.intendedParentId),
                    [r.surrogateId, r.intendedParentId]);
            });

            departments.forEach(function (dept) {
                var positions = index(dept && dept.positions);
                list(dept && dept.assignments).forEach(function (a) {
                    if (!a) return;
                    var post = a.title || (positions.get(a.positionId) || {}).name || 'an office';
                    var ids = [a.characterId];
                    add('office_' + a.id, a.startYear, 'office', 'appointment',
                        fullName(a.characterId) + ' took office as ' + post, ids, { locationId: dept.locationId });
                    add('office_end_' + a.id, a.endYear, 'office', 'office_end',
                        fullName(a.characterId) + ' left office as ' + post, ids, { locationId: dept.locationId });
                });
            });
            places.forEach(function (place) {
                list(place.leaderAssignments).forEach(function (a) {
                    if (!a || !a.characterId) return;
                    add('leader_' + a.id, a.startYear, 'office', 'leader',
                        fullName(a.characterId) + ' became leader of ' + placeName(place.id), [a.characterId],
                        { locationId: place.id });
                });
            });

            list(data.disasters).forEach(function (d, i) {
                if (!d) return;
                var deaths = d.actualDeaths || d.deaths || 0;
                add('disaster_' + (d.id || i), d.year, 'disaster', 'disaster',
                    title(d.disasterType || 'Disaster') + ' struck ' + placeName(d.locationId, d.locationName), [],
                    { locationId: d.locationId, description: deaths ? deaths + ' died' : '' });
            });
            list(data.crimes).forEach(function (crime, i) {
                if (!crime) return;
                var who = crime.perpetratorId ? fullName(crime.perpetratorId) : 'Someone';
                var against = crime.victimId ? ' against ' + fullName(crime.victimId) : '';
                add('crime_' + (crime.id || i), crime.year, 'crime', 'crime',
                    title(crime.type || crime.crimeType || 'crime') + ': ' + who + against,
                    [crime.perpetratorId, crime.victimId], { locationId: crime.locationId });
            });

            events.sort(function (a, b) { return a.year - b.year; });
            return events;
        }

        function events() {
            if (!cache) cache = collect();
            return cache;
        }

        function filter(criteria) {
            criteria = criteria || {};
            var inside = criteria.placeId ? placeAndInside(criteria.placeId) : null;
            var needle = String(criteria.search || '').trim().toLowerCase();
            return events().filter(function (e) {
                if (criteria.hidden && criteria.hidden.indexOf(e.category) !== -1) return false;
                if (isYear(criteria.from) && e.year < criteria.from) return false;
                if (isYear(criteria.to) && e.year > criteria.to) return false;
                if (criteria.characterId && e.characterIds.indexOf(criteria.characterId) === -1) return false;
                if (inside && !inside.has(e.locationId)) return false;
                return !needle || (e.title + ' ' + e.description).toLowerCase().indexOf(needle) !== -1;
            });
        }

        // ---------------------------------------------------------- snapshot

        // Everyone living in a place (or anywhere inside it) in a given year.
        function residents(placeId, year) {
            var inside = placeAndInside(placeId);
            var out = [];
            people.forEach(function (c, id) {
                var status = personAt(id, year).status;
                if (status !== 'alive' && status !== 'unknown') return;
                var at = whereAt(id, year);
                if (at && inside.has(at.id)) out.push(snapshot(id, year));
            });
            return out.sort(function (a, b) {
                return (b.person.age === null ? -1 : b.person.age) - (a.person.age === null ? -1 : a.person.age) ||
                    a.person.name.localeCompare(b.person.name);
            });
        }

        // A person as they stood in that year: name, age, alive or not.
        function personAt(id, year) {
            var c = people.get(id);
            if (!c) return { id: id, name: 'Someone unknown', status: 'unknown', age: null };
            var state = lifeState ? lifeState(c, year) : null;
            var status = state ? state.status : 'unknown';
            // The life-state rule only names the death year for dated life events.
            var died = status === 'deceased' ? (isYear(state.deathYear) ? state.deathYear : c.deathYear) : null;
            // Dead, but nobody wrote down when.
            if (status === 'deceased_undated') status = 'deceased';
            var end = isYear(died) ? died : year;
            return {
                id: id, name: fullName(id), gender: c.gender || 'unknown', status: status,
                age: isYear(c.birthYear) && status !== 'not_born' && !(status === 'deceased' && !isYear(died))
                    ? end - c.birthYear : null,
                deathYear: isYear(died) ? died : null
            };
        }

        function snapshot(id, year) {
            var c = people.get(id);
            if (!c || !isYear(year)) return null;
            var self = personAt(id, year);
            var out = {
                person: self, year: year, birthYear: isYear(c.birthYear) ? c.birthYear : null,
                location: [], household: null, homes: [],
                parents: [], partners: [], children: [], siblings: [],
                friends: [], rivals: [], ties: [],
                skills: [], jobs: [], offices: [], ranks: [], schools: [],
                religion: null, culture: year === data.currentYear ? ((cultures.get(c.cultureId) || {}).name || null) : null,
                whereHow: null, placeId: null, studying: [],
                literate: null, traits: null,
                happened: filter({ characterId: id, from: year, to: year }),
                years: []
            };
            var seenYears = {};
            filter({ characterId: id }).forEach(function (e) {
                if (!seenYears[e.year]) { seenYears[e.year] = true; out.years.push(e.year); }
            });
            if (self.status === 'not_born') return out;

            var at = self.status === 'deceased' && isYear(self.deathYear) && self.deathYear < year
                ? whereAt(id, self.deathYear) : whereAt(id, year);
            if (at) {
                out.placeId = at.id;
                out.location = placePath(at.id);
                if (!out.location.length && at.name) out.location = [at.name];
                out.whereHow = at.how;
            }
            var membership = householdAt(c, year);
            var householdId = membership && membership.household.id;
            if (membership) {
                out.household = { id: householdId, name: membership.household.name || 'Unnamed household',
                    head: membership.head };
            }
            homesAt(c, year).forEach(function (home) {
                if (out.homes.indexOf(home.name) === -1) out.homes.push(home.name);
            });

            // Family.
            function born(otherId) {
                var other = people.get(otherId);
                return !!other && !(isYear(other.birthYear) && other.birthYear > year);
            }
            var parentIds = [];
            list(data.parentChildEdges).forEach(function (e) {
                if (!edgeApplies(e, year)) return;
                var how = e.parentType === 'legal' ? 'adoptive' : e.parentType === 'social' ? 'foster' : '';
                if (e.childId === id && born(e.parentId) && parentIds.indexOf(e.parentId) === -1) {
                    parentIds.push(e.parentId);
                    out.parents.push(Object.assign(personAt(e.parentId, year), { note: how }));
                }
                if (e.parentId === id && born(e.childId) &&
                    !out.children.some(function (x) { return x.id === e.childId; })) {
                    out.children.push(Object.assign(personAt(e.childId, year), { note: how }));
                }
            });
            list(data.parentChildEdges).forEach(function (e) {
                if (!edgeApplies(e, year) || e.childId === id || parentIds.indexOf(e.parentId) === -1 || !born(e.childId)) return;
                if (out.siblings.some(function (x) { return x.id === e.childId; })) return;
                out.siblings.push(personAt(e.childId, year));
            });
            var byAge = function (a, b) { return (b.age || 0) - (a.age || 0); };
            out.children.sort(byAge);
            out.siblings.sort(byAge);

            // Everyone else they were tied to.
            list(data.relationships).forEach(function (r) {
                if (!r || r.status === 'declined' || r.status === 'proposed' || r.status === 'pending') return;
                if (!isYear(r.startYear) && year !== data.currentYear) return;
                var isA = r.participantA === id;
                if (!isA && r.participantB !== id) return;
                if (!covers(r, year)) return;
                // Finished, but nobody wrote down when: not safe to place in any year.
                if ((r.status === 'ended' || r.status === 'widowed') && !isYear(r.endYear)) return;
                var other = personAt(isA ? r.participantB : r.participantA, year);
                if (other.status === 'not_born') return;
                var since = isYear(r.startYear) ? 'since ' + r.startYear : '';
                var bucket = null, note = since;
                if (ROMANCE[r.type]) {
                    bucket = out.partners;
                    var label = list(r.attributes).indexOf('married') !== -1 ? 'married'
                        : list(r.attributes).indexOf('engaged') !== -1 ? 'engaged'
                        : r.type === 'committed' ? 'partner' : r.type === 'casual_dating' ? 'dating' : 'one night';
                    note = [label, since].filter(Boolean).join(' ');
                } else if (r.type === 'friendship') {
                    bucket = out.friends;
                } else if (r.type === 'rivalry' || r.type === 'enmity') {
                    bucket = out.rivals;
                    note = [r.type === 'enmity' ? 'enemy' : 'rival', since].filter(Boolean).join(' ');
                } else if (WORK_TIES[r.type]) {
                    bucket = out.ties;
                    var role = r.type === 'apprenticeship' ? (isA ? 'apprentice' : 'master')
                        : r.type === 'mastership' ? (isA ? 'protégé' : 'mentor')
                        : r.type === 'employment' ? 'work contact' : 'guild fellow';
                    note = [role, since].filter(Boolean).join(' ');
                }
                if (bucket) bucket.push(Object.assign(other, { note: note }));
            });

            // Work.
            list(c.professions).forEach(function (p) {
                if (!p || (!isYear(p.startYear) && year !== data.currentYear) || !covers(p, year)) return;
                var level = latest(p.skillHistory, year);
                var specs = latest(p.specHistory, year);
                out.skills.push({
                    name: p.name || 'Unnamed',
                    level: level && typeof level.skillLevel === 'number' ? level.skillLevel : null,
                    specs: specs && Array.isArray(specs.value) ? specs.value.map(function (s) {
                        return typeof s === 'string' ? s : s && s.name;
                    }).filter(Boolean) : [],
                    since: isYear(p.startYear) ? p.startYear : null
                });
            });
            list(c.employmentHistory).forEach(function (job) {
                var start = parseInt(job && job.startDate, 10);
                var end = parseInt(job && job.endDate, 10);
                if (!(start <= year) || end < year) return;
                out.jobs.push((job.roleName || 'Worker') + (job.employerName ? ' for ' + job.employerName : ''));
            });
            facilityJobs(data, id).forEach(function (job) {
                if (!(job.startYear <= year) || (isYear(job.endYear) && job.endYear < year)) return;
                out.jobs.push(job.title + ' at the ' + job.facility + ', ' + placeName(job.locationId));
            });
            departments.forEach(function (dept) {
                var positions = index(dept && dept.positions);
                list(dept && dept.assignments).forEach(function (a) {
                    if (!a || a.characterId !== id || !isYear(a.startYear) || !covers(a, year)) return;
                    var post = a.title || (positions.get(a.positionId) || {}).name || 'Office';
                    out.offices.push(post + (dept.name ? ', ' + dept.name : ''));
                });
            });
            places.forEach(function (place) {
                list(place.leaderAssignments).forEach(function (a) {
                    if (a && a.characterId === id && isYear(a.startYear) && covers(a, year)) {
                        out.offices.push('Leader of ' + placeName(place.id));
                    }
                });
            });
            list(c.rankAssignments).forEach(function (a) {
                if (!a || (!isYear(a.assignedYear) && year !== data.currentYear) ||
                    (isYear(a.assignedYear) && a.assignedYear > year)) return;
                if (isYear(a.deprecatedYear) ? year > a.deprecatedYear : a.isDeprecated === true) return;
                var rank = ranks.get(a.rankId);
                var historicalDefinition = null;
                if (year !== data.currentYear && rank && Array.isArray(rank.definitionHistory)) {
                    rank.definitionHistory.forEach(function (entry) {
                        if (entry && Number.isInteger(entry.effectiveYear)
                            && entry.effectiveYear <= year
                            && (!historicalDefinition || entry.effectiveYear >= historicalDefinition.effectiveYear)) {
                            historicalDefinition = entry;
                        }
                    });
                }
                // Never borrow today's mutable catalogue label for an earlier
                // year. Use the latest dated definition, or the assignment's
                // own custom title when no catalogue snapshot exists.
                var rankLabel = year === data.currentYear
                    ? ((rank && rank.name) || a.name || a.customTitle || 'Rank')
                    : ((historicalDefinition && historicalDefinition.snapshot
                        && historicalDefinition.snapshot.name) || a.customTitle || null);
                out.ranks.push(rankLabel || 'Rank definition unavailable');
            });
            Object.keys(c.education || {}).forEach(function (institutionId) {
                var record = c.education[institutionId] || {};
                var status = latest(record.statusHistory, year);
                var state = status ? status.status : null;
                if (!list(record.statusHistory).length && Number(record.enrolledYear) <= year) {
                    state = record.graduatedYear && record.graduatedYear <= year ? 'graduated'
                        : record.withdrawnYear && record.withdrawnYear <= year ? 'withdrawn' : 'enrolled';
                }
                if (!state) return;
                var school = institutions.get(institutionId) || {};
                out.schools.push((school.name || 'School') + ' (' + state + ')');
                if (state === 'enrolled' && school.locationId && school.locationId !== out.placeId &&
                    places.has(school.locationId)) {
                    out.studying.push((school.name || 'School') + ' in ' + placeName(school.locationId));
                }
            });

            // Beliefs and character.
            var faith = latest(c.religionHistory, year);
            var religionId = faith ? faith.toReligionId
                : list(c.religionHistory).length ? list(c.religionHistory)[0].fromReligionId
                    : year === data.currentYear ? c.religionId : null;
            out.religion = (religions.get(religionId) || {}).name || (faith && faith.toReligionName) || null;
            var literacy = latest(c.literacyHistory, year);
            if (literacy) out.literate = literacy.value === true;
            var traits = latest(c.traitHistory, year);
            var known = traits ? traits.traits : (year === data.currentYear ? c.traits : null);
            if (known) {
                out.traits = list(known).map(function (t) { return typeof t === 'string' ? title(t) : t && t.name; }).filter(Boolean);
            }
            return out;
        }

        return {
            categories: CATEGORIES,
            events: events,
            filter: filter,
            snapshot: snapshot,
            residents: residents,
            whereAt: whereAt,
            personAt: personAt,
            placePath: placePath,
            people: function () {
                return characters.map(function (c) {
                    return { id: c.id, name: fullName(c.id), birthYear: isYear(c.birthYear) ? c.birthYear : null };
                }).sort(function (a, b) { return a.name.localeCompare(b.name); });
            },
            places: function () {
                return Array.from(places.keys()).map(function (id) {
                    return { id: id, label: placePath(id).join(' \u2039 ') };
                }).sort(function (a, b) {
                    return placePath(a.id).reverse().join('/').localeCompare(placePath(b.id).reverse().join('/'));
                });
            }
        };
    }

    var api = { create: create, CATEGORIES: CATEGORIES };
    root.TimelineData = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
