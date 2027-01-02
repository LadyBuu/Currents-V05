/**
 * =============================================================================
 * STILL WATERS - SETTLEMENT FEATURE DEFINITIONS
 * js/settlement/settlement-feature-definitions.js
 * =============================================================================
 *
 * AUTHORITATIVE OWNER OF FEATURE DEFINITIONS AND FEATURE CATEGORIES.
 *
 * This file contains the canonical catalog of settlement features and the
 * canonical list of feature categories. Every feature definition declares
 * every effect field explicitly. Missing fields are not permitted.
 *
 * It is pure data. It has no dependencies. It does not read state. It does
 * not mutate anything. It does not validate. It does not check
 * prerequisites. It does not calculate cost or effects. It does not decide
 * whether a settlement can build a feature.
 *
 * Contract reference: Settlement Architecture Contracts §4 (Field
 * Classification), §8 (Definitions), §32 (Completion Standard).
 *
 * Field conventions for every feature:
 *   id             string   canonical identifier
 *   name           string   display name
 *   category       string   must match a FEATURE_CATEGORY id
 *   description    string   short human-readable description
 *   cost           number   one-time build cost in gold (>= 0)
 *   maintenance    number   annual maintenance cost in gold (>= 0)
 *   prosperityBonus number  additive prosperity contribution (>= 0)
 *   crimeReduction  number  additive crime-rate reduction (>= 0)
 *   defense         number  additive defense contribution (>= 0)
 *   tradeBonus      number  multiplicative trade factor (>= 1.0)
 *   educationBonus  number  multiplicative education factor (>= 1.0)
 *   literacyBonus   number  additive literacy contribution (>= 0)
 *   isPublic        boolean whether the feature is settlement-owned
 *
 * Every numeric field has an explicit value. If a feature has no trade
 * bonus, it declares tradeBonus: 1.0, not omission. If a feature has no
 * prosperity effect, it declares prosperityBonus: 0. This makes the
 * definition table a complete record rather than a sparse one.
 *
 * =============================================================================
 */

(function () {
    'use strict';

    // =========================================================================
    // FEATURE CATEGORIES
    // =========================================================================

    var FEATURE_CATEGORIES = Object.freeze([
        Object.freeze({ id: 'defensive',      name: 'Defensive' }),
        Object.freeze({ id: 'civic',          name: 'Civic' }),
        Object.freeze({ id: 'military',       name: 'Military' }),
        Object.freeze({ id: 'aesthetic',      name: 'Aesthetic' }),
        Object.freeze({ id: 'infrastructure', name: 'Infrastructure' }),
        Object.freeze({ id: 'services',       name: 'Public services' }),
        Object.freeze({ id: 'culture',        name: 'Culture' }),
        Object.freeze({ id: 'transport',      name: 'Transport and post' })
    ]);

    // =========================================================================
    // FEATURES
    // =========================================================================

    var FEATURES = Object.freeze([
        // ----------------------------------------------------------------
        // DEFENSIVE
        // ----------------------------------------------------------------
        Object.freeze({
            id: 'walls',
            name: 'Defensive Walls',
            category: 'defensive',
            description: 'Stone walls for protection',
            cost: 500,
            maintenance: 10,
            prosperityBonus: 5,
            crimeReduction: 0.10,
            defense: 5,
            tradeBonus: 1.0,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true
        }),
        Object.freeze({
            id: 'fort',
            name: 'Fortification',
            category: 'defensive',
            description: 'Military stronghold',
            cost: 600,
            maintenance: 15,
            prosperityBonus: 3,
            crimeReduction: 0.15,
            defense: 8,
            tradeBonus: 1.0,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true,
            staffRoles: Object.freeze(['Commander', 'Guard'])
        }),
        Object.freeze({
            id: 'watchtower',
            name: 'Watchtower',
            category: 'defensive',
            description: 'Lookout post',
            cost: 150,
            maintenance: 4,
            prosperityBonus: 0,
            crimeReduction: 0.10,
            defense: 3,
            tradeBonus: 1.0,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true,
            staffRoles: Object.freeze(['Lookout'])
        }),
        Object.freeze({
            id: 'moat',
            name: 'Moat',
            category: 'defensive',
            description: 'Water-filled defensive ditch',
            cost: 350,
            maintenance: 8,
            prosperityBonus: 2,
            crimeReduction: 0.08,
            defense: 6,
            tradeBonus: 1.0,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true
        }),

        // ----------------------------------------------------------------
        // CIVIC
        // ----------------------------------------------------------------
        Object.freeze({
            id: 'town_hall',
            name: 'Town Hall',
            category: 'civic',
            description: 'Government and administration center',
            cost: 300,
            maintenance: 8,
            prosperityBonus: 6,
            crimeReduction: 0.05,
            defense: 0,
            tradeBonus: 1.0,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true,
            staffRoles: Object.freeze(['Clerk', 'Caretaker'])
        }),
        Object.freeze({
            id: 'courthouse',
            name: 'Courthouse',
            category: 'civic',
            description: 'Center of justice',
            cost: 300,
            maintenance: 8,
            prosperityBonus: 5,
            crimeReduction: 0.25,
            defense: 0,
            tradeBonus: 1.0,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true,
            staffRoles: Object.freeze(['Judge', 'Clerk', 'Bailiff'])
        }),
        Object.freeze({
            id: 'school',
            name: 'School',
            category: 'civic',
            description: 'Center of learning',
            cost: 200,
            maintenance: 5,
            prosperityBonus: 12,
            crimeReduction: 0,
            defense: 0,
            tradeBonus: 1.0,
            educationBonus: 1.2,
            literacyBonus: 5,
            isPublic: true
        }),
        Object.freeze({
            id: 'library',
            name: 'Library',
            category: 'civic',
            description: 'Center of knowledge',
            cost: 250,
            maintenance: 8,
            prosperityBonus: 10,
            crimeReduction: 0,
            defense: 0,
            tradeBonus: 1.0,
            educationBonus: 1.3,
            literacyBonus: 8,
            isPublic: true,
            staffRoles: Object.freeze(['Librarian', 'Copyist'])
        }),
        Object.freeze({
            id: 'market_square',
            name: 'Market Square',
            category: 'civic',
            description: 'Center of commerce',
            cost: 200,
            maintenance: 5,
            prosperityBonus: 10,
            crimeReduction: 0,
            defense: 0,
            tradeBonus: 1.3,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true
        }),
        Object.freeze({
            id: 'guildhall',
            name: 'Guildhall',
            category: 'civic',
            description: 'Guild headquarters',
            cost: 250,
            maintenance: 4,
            prosperityBonus: 7,
            crimeReduction: 0,
            defense: 0,
            tradeBonus: 1.2,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true
        }),

        // ----------------------------------------------------------------
        // MILITARY
        // ----------------------------------------------------------------
        Object.freeze({
            id: 'barracks',
            name: 'Barracks',
            category: 'military',
            description: 'Soldier housing',
            cost: 350,
            maintenance: 10,
            prosperityBonus: 2,
            crimeReduction: 0.20,
            defense: 0,
            tradeBonus: 1.0,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true,
            staffRoles: Object.freeze(['Sergeant', 'Soldier'])
        }),
        Object.freeze({
            id: 'garrison',
            name: 'Garrison',
            category: 'military',
            description: 'Permanent military base',
            cost: 500,
            maintenance: 15,
            prosperityBonus: 3,
            crimeReduction: 0.25,
            defense: 0,
            tradeBonus: 1.0,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true,
            staffRoles: Object.freeze(['Commander', 'Soldier'])
        }),

        // ----------------------------------------------------------------
        // AESTHETIC
        // ----------------------------------------------------------------
        Object.freeze({
            id: 'park',
            name: 'Public Park',
            category: 'aesthetic',
            description: 'Public green space',
            cost: 100,
            maintenance: 3,
            prosperityBonus: 4,
            crimeReduction: 0,
            defense: 0,
            tradeBonus: 1.0,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true
        }),
        Object.freeze({
            id: 'gardens',
            name: 'Public Gardens',
            category: 'aesthetic',
            description: 'Ornamental gardens',
            cost: 150,
            maintenance: 4,
            prosperityBonus: 5,
            crimeReduction: 0,
            defense: 0,
            tradeBonus: 1.0,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true
        }),

        // ----------------------------------------------------------------
        // INFRASTRUCTURE
        // ----------------------------------------------------------------
        Object.freeze({
            id: 'paved_roads',
            name: 'Paved Roads',
            category: 'infrastructure',
            description: 'Stone-paved streets',
            cost: 250,
            maintenance: 8,
            prosperityBonus: 7,
            crimeReduction: 0,
            defense: 0,
            tradeBonus: 1.0,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true
        }),
        Object.freeze({
            id: 'sewer_system',
            name: 'Sewer System',
            category: 'infrastructure',
            description: 'Underground drainage',
            cost: 300,
            maintenance: 6,
            prosperityBonus: 8,
            crimeReduction: 0.08,
            defense: 0,
            tradeBonus: 1.0,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true
        }),
        Object.freeze({
            id: 'water_system',
            name: 'Water System',
            category: 'infrastructure',
            description: 'Aqueducts and public fountains',
            cost: 250,
            maintenance: 5,
            prosperityBonus: 6,
            crimeReduction: 0,
            defense: 0,
            tradeBonus: 1.0,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true
        }),
        Object.freeze({
            id: 'bridge',
            name: 'Bridge',
            category: 'infrastructure',
            description: 'Public crossing over water',
            cost: 200,
            maintenance: 4,
            prosperityBonus: 5,
            crimeReduction: 0,
            defense: 0,
            tradeBonus: 1.0,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true
        }),

        // ----------------------------------------------------------------
        // STAFFED FACILITIES: services, culture, transport
        // ----------------------------------------------------------------
        Object.freeze({
            id: 'infirmary',
            name: 'Infirmary',
            category: 'services',
            description: 'Care for the sick and injured',
            cost: 300,
            maintenance: 8,
            prosperityBonus: 3,
            crimeReduction: 0.00,
            defense: 0,
            tradeBonus: 1.00,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true,
            staffRoles: Object.freeze(['Physician', 'Nurse', 'Orderly'])
        }),
        Object.freeze({
            id: 'watch_house',
            name: 'Watch House',
            category: 'services',
            description: 'Keeping the peace',
            cost: 250,
            maintenance: 6,
            prosperityBonus: 0,
            crimeReduction: 0.10,
            defense: 0,
            tradeBonus: 1.00,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true,
            staffRoles: Object.freeze(['Captain', 'Constable', 'Watch Member'])
        }),
        Object.freeze({
            id: 'theatre',
            name: 'Theatre',
            category: 'culture',
            description: 'Plays, music and gatherings',
            cost: 250,
            maintenance: 5,
            prosperityBonus: 3,
            crimeReduction: 0.00,
            defense: 0,
            tradeBonus: 1.00,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true,
            staffRoles: Object.freeze(['Manager', 'Performer', 'Stagehand'])
        }),
        Object.freeze({
            id: 'museum',
            name: 'Museum',
            category: 'culture',
            description: 'Collections on public display',
            cost: 300,
            maintenance: 6,
            prosperityBonus: 2,
            crimeReduction: 0.00,
            defense: 0,
            tradeBonus: 1.00,
            educationBonus: 1.0,
            literacyBonus: 1,
            isPublic: true,
            staffRoles: Object.freeze(['Curator', 'Guide', 'Caretaker'])
        }),
        Object.freeze({
            id: 'bathhouse',
            name: 'Bathhouse',
            category: 'culture',
            description: 'Public baths',
            cost: 200,
            maintenance: 5,
            prosperityBonus: 2,
            crimeReduction: 0.00,
            defense: 0,
            tradeBonus: 1.00,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true,
            staffRoles: Object.freeze(['Keeper', 'Attendant'])
        }),
        Object.freeze({
            id: 'post_office',
            name: 'Post Office',
            category: 'transport',
            description: 'Letters and parcels',
            cost: 150,
            maintenance: 4,
            prosperityBonus: 1,
            crimeReduction: 0.00,
            defense: 0,
            tradeBonus: 1.05,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true,
            staffRoles: Object.freeze(['Postmaster', 'Clerk', 'Courier'])
        }),
        Object.freeze({
            id: 'docks',
            name: 'Docks',
            category: 'transport',
            description: 'Moorings, wharves and cargo',
            cost: 400,
            maintenance: 10,
            prosperityBonus: 3,
            crimeReduction: 0.00,
            defense: 0,
            tradeBonus: 1.15,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true,
            staffRoles: Object.freeze(['Harbour Master', 'Docker', 'Pilot'])
        }),
        Object.freeze({
            id: 'stables',
            name: 'Coaching Stables',
            category: 'transport',
            description: 'Horses and carriages for hire',
            cost: 200,
            maintenance: 5,
            prosperityBonus: 1,
            crimeReduction: 0.00,
            defense: 0,
            tradeBonus: 1.05,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true,
            staffRoles: Object.freeze(['Stable Master', 'Driver', 'Groom'])
        }),
        Object.freeze({
            id: 'railway_station',
            name: 'Railway Station',
            category: 'transport',
            description: 'Passengers and freight by rail',
            cost: 600,
            maintenance: 14,
            prosperityBonus: 4,
            crimeReduction: 0.00,
            defense: 0,
            tradeBonus: 1.20,
            educationBonus: 1.0,
            literacyBonus: 0,
            isPublic: true,
            staffRoles: Object.freeze(['Station Master', 'Signaller', 'Porter'])
        })
    ]);

    // =========================================================================
    // ERAS
    // =========================================================================
    //
    // A feature id is the stable concept; an era only changes what it is
    // called and whether it can be newly built. Costs and effects never
    // change with the era. A string renames the feature, null means it is
    // not offered in that era, and no entry keeps the name above.

    var ERAS = Object.freeze([
        Object.freeze({ id: 'ancient',      name: 'Ancient' }),
        Object.freeze({ id: 'medieval',     name: 'Medieval' }),
        Object.freeze({ id: 'early_modern', name: 'Early modern' }),
        Object.freeze({ id: 'industrial',   name: 'Industrial' }),
        Object.freeze({ id: 'modern',       name: 'Modern' })
    ]);

    function _variant(name, description) {
        return Object.freeze({ name: name, description: description });
    }

    var ERA_VARIANTS = Object.freeze({
        infirmary: Object.freeze({
            ancient: _variant('Healer\u2019s House', 'Healers and their remedies'),
            industrial: _variant('Hospital', 'Wards and surgeons'),
            modern: _variant('Hospital', 'Hospital and emergency care')
        }),
        watch_house: Object.freeze({
            ancient: _variant('Guard Post', 'Sentries who keep order'),
            industrial: _variant('Police Station', 'Constabulary headquarters'),
            modern: _variant('Police Station', 'Local police')
        }),
        theatre: Object.freeze({
            ancient: _variant('Amphitheatre', 'Open-air performances'),
            medieval: _variant('Playhouse', 'Players and minstrels'),
            modern: _variant('Performing Arts Centre', 'Stage, screen and music')
        }),
        museum: Object.freeze({ ancient: null, medieval: null }),
        post_office: Object.freeze({
            ancient: _variant('Courier Post', 'Runners carrying messages'),
            medieval: _variant('Messenger House', 'Riders and messengers')
        }),
        docks: Object.freeze({
            ancient: _variant('Landing Stage', 'Where boats are drawn up'),
            modern: _variant('Port', 'Cargo and passenger port')
        }),
        stables: Object.freeze({
            ancient: _variant('Stables', 'Mounts and pack animals'),
            modern: null
        }),
        railway_station: Object.freeze({ ancient: null, medieval: null, early_modern: null }),
        walls: Object.freeze({
            ancient: _variant('Ramparts', 'Earth and stone ramparts'),
            medieval: _variant('Stone Walls', 'Stone walls and gates'),
            modern: null
        }),
        fort: Object.freeze({
            ancient: _variant('Citadel', 'Fortified high ground'),
            medieval: _variant('Castle Keep', 'Fortified stronghold'),
            modern: _variant('Military Installation', 'Secured defence site')
        }),
        watchtower: Object.freeze({
            modern: _variant('Surveillance Network', 'Cameras and monitoring posts')
        }),
        moat: Object.freeze({ industrial: null, modern: null }),
        town_hall: Object.freeze({
            ancient: _variant('Council House', 'Where elders and officials meet'),
            modern: _variant('Municipal Offices', 'Local government and public services')
        }),
        courthouse: Object.freeze({
            ancient: _variant('Judgement Hall', 'Where disputes are heard'),
            medieval: _variant('Court House', 'Where manorial and town courts sit')
        }),
        school: Object.freeze({
            ancient: _variant('Scribal School', 'Teaching of letters and reckoning'),
            medieval: _variant('Parish School', 'Lessons run by clergy or masters'),
            modern: _variant('Public School', 'State schooling')
        }),
        library: Object.freeze({
            ancient: _variant('Archive', 'Stored tablets and scrolls'),
            medieval: _variant('Scriptorium', 'Copying and keeping of manuscripts'),
            modern: _variant('Public Library', 'Free lending library')
        }),
        market_square: Object.freeze({
            modern: _variant('Shopping District', 'Shops and markets')
        }),
        guildhall: Object.freeze({
            ancient: _variant('Craft Lodge', 'Meeting place of the crafts'),
            industrial: _variant('Trades Hall', 'Home of trade societies and unions'),
            modern: _variant('Business Centre', 'Chamber of commerce and offices')
        }),
        barracks: Object.freeze({
            ancient: _variant('Warriors\u2019 Quarters', 'Housing for fighting men')
        }),
        garrison: Object.freeze({
            modern: _variant('Military Base', 'Permanent military base')
        }),
        paved_roads: Object.freeze({
            ancient: _variant('Stone Roads', 'Laid stone ways'),
            medieval: _variant('Cobbled Streets', 'Cobbled streets'),
            industrial: _variant('Macadam Roads', 'Crushed-stone roads'),
            modern: _variant('Asphalt Roads', 'Surfaced streets')
        }),
        sewer_system: Object.freeze({
            ancient: _variant('Drains', 'Channels carrying waste away'),
            medieval: _variant('Drainage Ditches', 'Gutters and culverts')
        }),
        water_system: Object.freeze({
            ancient: _variant('Aqueducts and Fountains', 'Channelled water supply'),
            medieval: _variant('Wells and Conduits', 'Shared wells and piped conduits'),
            industrial: _variant('Waterworks', 'Pumping stations and mains'),
            modern: _variant('Mains Water', 'Treated piped water')
        })
    });

    // =========================================================================
    // FACILITY JOBS
    // =========================================================================

    // Every facility appointment a character has held, named for the world's
    // era. startYear and endYear are the first and last years worked.
    function getFacilityJobs(data, characterId) {
        var settlements = (data && data.settlementData) || {};
        var jobs = [];
        Object.keys(settlements).forEach(function (locationId) {
            (settlements[locationId].facilityStaff || []).forEach(function (record) {
                if (!record || record.characterId !== characterId) return;
                var feature = FEATURES.filter(function (f) { return f.id === record.featureId; })[0];
                var variant = (ERA_VARIANTS[record.featureId] || {})[data.settlementEra];
                jobs.push({
                    locationId: locationId,
                    facility: (variant && variant.name) || (feature && feature.name) || 'a facility',
                    title: record.title,
                    annualWage: record.annualWage,
                    startYear: record.startYear,
                    endYear: record.endYear
                });
            });
        });
        return jobs.sort(function (a, b) { return a.startYear - b.startYear; });
    }

    // =========================================================================
    // EXPORTS
    // =========================================================================

    window.SettlementFeatureDefinitions = Object.freeze({
        FEATURES: FEATURES,
        FEATURE_CATEGORIES: FEATURE_CATEGORIES,
        ERAS: ERAS,
        ERA_VARIANTS: ERA_VARIANTS,
        getFacilityJobs: getFacilityJobs
    });

})();
