/**
 * =============================================================================
 * STILL WATERS - INDUSTRY TYPE DEFAULTS (industry-type-defaults.js)
 * =============================================================================
 *
 * LOCATION: js/industry/industry-type-defaults.js
 *
 * Built-in initial enterprise type definitions.
 *
 * RULES:
 *   - Pure data. No functions. No dependencies.
 *   - Used only during explicit initialization.
 *   - Never returned by queries as a fallback.
 *
 * =============================================================================
 */

(function() {
    'use strict';

    var DEFAULTS = [
        {
            id: 'hut_workshop',
            name: 'Hut Workshop',
            category: 'subsistence',
            baseIncome: 3,
            baseExpenses: 1,
            baseWages: 2,
            baseWorkers: 1,
            baseCost: 10,
            maxWorkers: 2,
            description: 'A single person working from home — making basic goods for survival and local trade'
        },
        {
            id: 'small_workshop',
            name: 'Small Workshop',
            category: 'craft',
            baseIncome: 8,
            baseExpenses: 3,
            baseWages: 4,
            baseWorkers: 2,
            baseCost: 30,
            maxWorkers: 4,
            description: 'A modest workshop with a few workers producing goods for local consumption and trade'
        },
        {
            id: 'town_workshop',
            name: 'Town Workshop',
            category: 'craft',
            baseIncome: 15,
            baseExpenses: 6,
            baseWages: 6,
            baseWorkers: 3,
            baseCost: 60,
            maxWorkers: 8,
            description: 'A proper workshop in a town or village — producing quality goods for the local market'
        },
        {
            id: 'manufactory',
            name: 'Manufactory',
            category: 'manufacturing',
            baseIncome: 30,
            baseExpenses: 12,
            baseWages: 10,
            baseWorkers: 6,
            baseCost: 120,
            maxWorkers: 20,
            description: 'A substantial production facility with multiple workers and organized production lines'
        },
        {
            id: 'factory',
            name: 'Factory',
            category: 'manufacturing',
            baseIncome: 50,
            baseExpenses: 20,
            baseWages: 14,
            baseWorkers: 10,
            baseCost: 250,
            maxWorkers: 40,
            description: 'A large industrial facility with machinery, skilled workers, and mass production capacity'
        },
        {
            id: 'industrial_complex',
            name: 'Industrial Complex',
            category: 'manufacturing',
            baseIncome: 80,
            baseExpenses: 35,
            baseWages: 18,
            baseWorkers: 20,
            baseCost: 500,
            maxWorkers: 80,
            description: 'A major industrial enterprise with multiple buildings and regional influence'
        },
        {
            id: 'grand_industry',
            name: 'Grand Industry',
            category: 'manufacturing',
            baseIncome: 150,
            baseExpenses: 60,
            baseWages: 25,
            baseWorkers: 40,
            baseCost: 1000,
            maxWorkers: 200,
            description: 'The pinnacle of production — an industrial empire that dominates markets'
        }
    ].concat([{"id":"sector_agriculture","name":"Agriculture & Animal Husbandry","category":"primary","baseIncome":12,"baseExpenses":5,"baseWages":4,"baseWorkers":3,"baseCost":25,"maxWorkers":12,"description":"Generic agriculture & animal husbandry enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_forestry","name":"Forestry & Timber","category":"primary","baseIncome":14,"baseExpenses":6,"baseWages":4,"baseWorkers":3,"baseCost":33,"maxWorkers":15,"description":"Generic forestry & timber enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_fishing","name":"Fishing & Aquaculture","category":"primary","baseIncome":16,"baseExpenses":7,"baseWages":4,"baseWorkers":3,"baseCost":41,"maxWorkers":18,"description":"Generic fishing & aquaculture enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_mining","name":"Mining & Quarrying","category":"primary","baseIncome":18,"baseExpenses":8,"baseWages":5,"baseWorkers":3,"baseCost":49,"maxWorkers":21,"description":"Generic mining & quarrying enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_energy","name":"Energy & Utilities","category":"utilities","baseIncome":20,"baseExpenses":9,"baseWages":5,"baseWorkers":4,"baseCost":57,"maxWorkers":24,"description":"Generic energy & utilities enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_water","name":"Water & Sanitation","category":"utilities","baseIncome":22,"baseExpenses":10,"baseWages":5,"baseWorkers":4,"baseCost":65,"maxWorkers":27,"description":"Generic water & sanitation enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_construction","name":"Construction & Engineering","category":"construction","baseIncome":24,"baseExpenses":11,"baseWages":6,"baseWorkers":4,"baseCost":73,"maxWorkers":30,"description":"Generic construction & engineering enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_manufacturing","name":"Manufacturing & Processing","category":"manufacturing","baseIncome":26,"baseExpenses":12,"baseWages":6,"baseWorkers":4,"baseCost":81,"maxWorkers":33,"description":"Generic manufacturing & processing enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_food","name":"Food & Beverage Production","category":"manufacturing","baseIncome":28,"baseExpenses":13,"baseWages":6,"baseWorkers":5,"baseCost":89,"maxWorkers":36,"description":"Generic food & beverage production enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_textiles","name":"Textiles & Clothing","category":"manufacturing","baseIncome":30,"baseExpenses":14,"baseWages":7,"baseWorkers":5,"baseCost":97,"maxWorkers":39,"description":"Generic textiles & clothing enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_crafts","name":"Crafts & Artisan Production","category":"craft","baseIncome":32,"baseExpenses":15,"baseWages":7,"baseWorkers":5,"baseCost":105,"maxWorkers":42,"description":"Generic crafts & artisan production enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_repair","name":"Repair & Maintenance","category":"services","baseIncome":34,"baseExpenses":16,"baseWages":7,"baseWorkers":5,"baseCost":113,"maxWorkers":45,"description":"Generic repair & maintenance enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_wholesale","name":"Wholesale & Distribution","category":"trade","baseIncome":36,"baseExpenses":17,"baseWages":8,"baseWorkers":6,"baseCost":121,"maxWorkers":48,"description":"Generic wholesale & distribution enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_retail","name":"Retail & Shops","category":"trade","baseIncome":38,"baseExpenses":18,"baseWages":8,"baseWorkers":6,"baseCost":129,"maxWorkers":51,"description":"Generic retail & shops enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_market","name":"Markets & Stalls","category":"trade","baseIncome":40,"baseExpenses":19,"baseWages":8,"baseWorkers":6,"baseCost":137,"maxWorkers":54,"description":"Generic markets & stalls enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_hospitality","name":"Hospitality & Accommodation","category":"services","baseIncome":42,"baseExpenses":20,"baseWages":9,"baseWorkers":6,"baseCost":145,"maxWorkers":57,"description":"Generic hospitality & accommodation enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_food_service","name":"Food Service & Catering","category":"services","baseIncome":44,"baseExpenses":21,"baseWages":9,"baseWorkers":7,"baseCost":153,"maxWorkers":60,"description":"Generic food service & catering enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_transport","name":"Transport & Logistics","category":"transport","baseIncome":46,"baseExpenses":22,"baseWages":9,"baseWorkers":7,"baseCost":161,"maxWorkers":63,"description":"Generic transport & logistics enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_communications","name":"Communications & Media","category":"communications","baseIncome":48,"baseExpenses":23,"baseWages":10,"baseWorkers":7,"baseCost":169,"maxWorkers":66,"description":"Generic communications & media enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_finance","name":"Finance & Insurance","category":"finance","baseIncome":50,"baseExpenses":24,"baseWages":10,"baseWorkers":7,"baseCost":177,"maxWorkers":69,"description":"Generic finance & insurance enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_real_estate","name":"Property & Real Estate","category":"services","baseIncome":52,"baseExpenses":25,"baseWages":10,"baseWorkers":8,"baseCost":185,"maxWorkers":72,"description":"Generic property & real estate enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_professional","name":"Professional & Administrative Services","category":"services","baseIncome":54,"baseExpenses":26,"baseWages":11,"baseWorkers":8,"baseCost":193,"maxWorkers":75,"description":"Generic professional & administrative services enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_education","name":"Education & Training","category":"public_services","baseIncome":56,"baseExpenses":27,"baseWages":11,"baseWorkers":8,"baseCost":201,"maxWorkers":78,"description":"Generic education & training enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_healthcare","name":"Healthcare & Care Services","category":"public_services","baseIncome":58,"baseExpenses":28,"baseWages":11,"baseWorkers":8,"baseCost":209,"maxWorkers":81,"description":"Generic healthcare & care services enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_science","name":"Science & Research","category":"research","baseIncome":60,"baseExpenses":29,"baseWages":12,"baseWorkers":9,"baseCost":217,"maxWorkers":84,"description":"Generic science & research enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_technology","name":"Technology & Information Services","category":"technology","baseIncome":62,"baseExpenses":30,"baseWages":12,"baseWorkers":9,"baseCost":225,"maxWorkers":87,"description":"Generic technology & information services enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_entertainment","name":"Arts, Culture & Entertainment","category":"culture","baseIncome":64,"baseExpenses":31,"baseWages":12,"baseWorkers":9,"baseCost":233,"maxWorkers":90,"description":"Generic arts, culture & entertainment enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_government","name":"Government & Public Administration","category":"public_services","baseIncome":66,"baseExpenses":32,"baseWages":13,"baseWorkers":9,"baseCost":241,"maxWorkers":93,"description":"Generic government & public administration enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_security","name":"Security & Protective Services","category":"public_services","baseIncome":68,"baseExpenses":33,"baseWages":13,"baseWorkers":10,"baseCost":249,"maxWorkers":96,"description":"Generic security & protective services enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_personal","name":"Personal & Domestic Services","category":"services","baseIncome":70,"baseExpenses":34,"baseWages":13,"baseWorkers":10,"baseCost":257,"maxWorkers":99,"description":"Generic personal & domestic services enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_religious","name":"Religious & Community Organisations","category":"community","baseIncome":72,"baseExpenses":35,"baseWages":14,"baseWorkers":10,"baseCost":265,"maxWorkers":102,"description":"Generic religious & community organisations enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_waste","name":"Waste & Recycling","category":"utilities","baseIncome":74,"baseExpenses":36,"baseWages":14,"baseWorkers":10,"baseCost":273,"maxWorkers":105,"description":"Generic waste & recycling enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_import_export","name":"Import & Export","category":"trade","baseIncome":76,"baseExpenses":37,"baseWages":14,"baseWorkers":11,"baseCost":281,"maxWorkers":108,"description":"Generic import & export enterprise. Adapt its name, size and operations to the historical period and local setting."},{"id":"sector_holding","name":"Holding & Investment Company","category":"finance","baseIncome":78,"baseExpenses":38,"baseWages":15,"baseWorkers":11,"baseCost":289,"maxWorkers":111,"description":"Generic holding & investment company enterprise. Adapt its name, size and operations to the historical period and local setting."}]);

    window.IndustryTypeDefaults = {
        get: function() {
            // Return a deep copy so callers cannot mutate the canonical defaults.
            var copy = [];
            for (var i = 0; i < DEFAULTS.length; i++) {
                var src = DEFAULTS[i];
                copy.push({
                    id: src.id,
                    name: src.name,
                    category: src.category,
                    baseIncome: src.baseIncome,
                    baseExpenses: src.baseExpenses,
                    baseWages: src.baseWages,
                    baseWorkers: src.baseWorkers,
                    baseCost: src.baseCost,
                    maxWorkers: src.maxWorkers,
                    description: src.description
                });
            }
            return copy;
        }
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.IndustryTypeDefaults;
    }

})();
