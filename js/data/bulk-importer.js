/**
 * bulk-importer.js — add many characters from a CSV or XLSX file.
 *
 * LOCATION: js/data/bulk-importer.js
 *
 * Additive only: existing records are never changed. The batch is written
 * through CharacterCreationCommands.bulkCreateCharacters, so it is saved
 * completely or not at all.
 */
(function () {
    'use strict';

    var MAX_ROWS = 2000;
    var FIELDS = [
        { key: 'name', label: 'Name', required: true, aliases: ['name', 'first name', 'firstname', 'given name'] },
        { key: 'surname', label: 'Surname', aliases: ['surname', 'last name', 'lastname', 'family name'] },
        { key: 'gender', label: 'Gender', aliases: ['gender', 'sex'] },
        { key: 'birthYear', label: 'Birth year', required: true, aliases: ['birth year', 'birthyear', 'born', 'birth'] },
        { key: 'deathYear', label: 'Death year', aliases: ['death year', 'deathyear', 'died', 'death'] },
        { key: 'birthplace', label: 'Birthplace', aliases: ['birthplace', 'birth place', 'place of birth', 'location'] },
        { key: 'culture', label: 'Culture', aliases: ['culture'] },
        { key: 'notes', label: 'Notes', aliases: ['notes', 'note'] }
    ];
    var GENDERS = { m: 'male', male: 'male', f: 'female', female: 'female', unknown: 'unknown' };

    var fileName = '';
    var headers = [];
    var rows = [];
    var mapping = {};
    var includeDuplicates = false;

    function $(id) { return document.getElementById(id); }
    function esc(v) {
        return String(v === null || v === undefined ? '' : v).replace(/[&<>"]/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
        });
    }
    function norm(v) { return String(v || '').trim().toLowerCase().replace(/\s+/g, ' '); }
    function identity(name, surname, birthYear) { return norm(name) + '|' + norm(surname) + '|' + Number(birthYear); }
    function records(key) {
        var data = window.masterData && window.masterData.data;
        return (data && Array.isArray(data[key])) ? data[key] : [];
    }

    /** Finds one record by name; ambiguity is an error, not a guess. */
    function byName(list, value, what) {
        var found = list.filter(function (r) {
            return norm(r.name) === norm(value) || norm(r.displayName) === norm(value);
        });
        if (found.length === 1) return { id: found[0].id };
        return { error: (found.length ? 'More than one ' + what + ' is called "' : 'No ' + what + ' called "') + value + '"' };
    }

    function year(value, label, errors) {
        var text = String(value).trim();
        if (text === '') return undefined;
        var n = Number(text);
        if (!Number.isInteger(n)) { errors.push(label + ' "' + text + '" is not a whole number'); return undefined; }
        if (n > window.getCurrentYear()) errors.push(label + ' ' + n + ' is after the current year');
        return n;
    }

    function evaluate() {
        var seen = {};
        records('characters').forEach(function (c) {
            if (!c.isDeleted) seen[identity(c.name, c.surname, c.birthYear)] = 'Already in this world';
        });
        return rows.map(function (entry) {
            function get(key) {
                var at = mapping[key];
                return at >= 0 ? String(entry.cells[at] || '').trim() : '';
            }
            var errors = [];
            var data = { name: get('name') };
            if (get('surname')) data.surname = get('surname');
            if (get('notes')) data.notes = get('notes');
            if (get('gender')) {
                var gender = GENDERS[norm(get('gender'))];
                if (gender) data.gender = gender;
                else errors.push('Gender "' + get('gender') + '" must be male, female or unknown');
            }
            var born = year(get('birthYear'), 'Birth year', errors);
            if (born === undefined) { if (!get('birthYear')) errors.push('Birth year is missing'); }
            else data.birthYear = born;
            var died = year(get('deathYear'), 'Death year', errors);
            if (died !== undefined) { data.deathYear = died; data.isDeceased = true; }
            if (get('birthplace')) {
                var place = byName(records('places'), get('birthplace'), 'location');
                if (place.id) data.birthplaceId = place.id; else errors.push(place.error);
            }
            if (get('culture')) {
                var culture = byName(records('cultures'), get('culture'), 'culture');
                if (culture.id) data.cultureId = culture.id; else errors.push(culture.error);
            }
            if (!errors.length) {
                var built = window.buildCharacter(data, { currentYear: window.getCurrentYear() });
                if (!built.success) errors.push(built.reason);
            }
            var duplicate = '';
            if (!errors.length) {
                var key = identity(data.name, data.surname, data.birthYear);
                duplicate = seen[key] || '';
                if (!seen[key]) seen[key] = 'Repeats line ' + entry.line;
            }
            return { line: entry.line, data: data, errors: errors, duplicate: duplicate,
                label: [get('name'), get('surname')].filter(Boolean).join(' ') || '(no name)' };
        });
    }

    function importable(results) {
        return results.filter(function (r) { return !r.errors.length && (includeDuplicates || !r.duplicate); });
    }

    function render() {
        var out = $('biReview');
        if (!headers.length) { out.innerHTML = ''; return; }
        var selects = FIELDS.map(function (f) {
            return '<label>' + f.label + (f.required ? ' *' : '') + '<select data-map="' + f.key + '">' +
                '<option value="-1">Not imported</option>' + headers.map(function (h, i) {
                    return '<option value="' + i + '"' + (mapping[f.key] === i ? ' selected' : '') + '>' +
                        esc(h || 'Column ' + (i + 1)) + '</option>';
                }).join('') + '</select></label>';
        }).join('');
        var html = '<section class="bi-card"><h2>2. Match columns</h2><div class="bi-map">' + selects + '</div></section>';

        var missing = FIELDS.filter(function (f) { return f.required && !(mapping[f.key] >= 0); });
        if (missing.length) {
            out.innerHTML = html + '<p class="bi-note">Choose a column for: ' +
                missing.map(function (f) { return f.label; }).join(', ') + '.</p>';
            return;
        }
        var results = evaluate();
        var ready = importable(results);
        var bad = results.filter(function (r) { return r.errors.length; }).length;
        var dupes = results.filter(function (r) { return r.duplicate; }).length;
        html += '<section class="bi-card"><h2>3. Preview</h2><p class="bi-note">' + ready.length + ' ready · ' +
            dupes + ' duplicate · ' + bad + ' with problems</p>' +
            (dupes ? '<label class="bi-check"><input type="checkbox" id="biDupes"' +
                (includeDuplicates ? ' checked' : '') + '> Import duplicates anyway</label>' : '') +
            '<ul class="bi-rows">' + results.map(function (r) {
                var skipped = r.errors.length || (r.duplicate && !includeDuplicates);
                var detail = r.errors.length ? r.errors.join('. ')
                    : [r.data.gender, 'born ' + r.data.birthYear,
                        r.data.isDeceased ? 'died ' + r.data.deathYear : '', r.duplicate].filter(Boolean).join(' · ');
                return '<li class="' + (r.errors.length ? 'bi-bad' : r.duplicate ? 'bi-dupe' : '') + '">' +
                    '<strong>' + esc(r.label) + '</strong><small>Line ' + r.line + (skipped ? ' · skipped' : '') +
                    ' · ' + esc(detail) + '</small></li>';
            }).join('') + '</ul>' +
            '<button type="button" class="bi-primary" id="biImport"' + (ready.length ? '' : ' disabled') +
            '>Add ' + ready.length + (ready.length === 1 ? ' character' : ' characters') + '</button></section>';
        out.innerHTML = html;
    }

    function status(message, tone) {
        var el = $('biStatus');
        el.textContent = message;
        el.className = 'bi-note' + (tone ? ' bi-' + tone : '');
    }

    function load(table) {
        var filled = table.map(function (cells, i) { return { cells: cells, line: i + 1 }; })
            .filter(function (r) { return r.cells.some(function (c) { return String(c).trim() !== ''; }); });
        if (filled.length < 2) throw new Error('The file needs a header row and at least one character.');
        if (filled.length - 1 > MAX_ROWS) throw new Error('Import at most ' + MAX_ROWS + ' characters at a time.');
        headers = Array.from(filled[0].cells, function (h) { return String(h || '').trim(); });
        rows = filled.slice(1);
        includeDuplicates = false;
        mapping = {};
        FIELDS.forEach(function (f) {
            var at = -1;
            headers.forEach(function (h, i) { if (at < 0 && f.aliases.indexOf(norm(h)) !== -1) at = i; });
            mapping[f.key] = at;
        });
        status(fileName + ': ' + rows.length + (rows.length === 1 ? ' row' : ' rows'));
        render();
    }

    function reset() { headers = []; rows = []; render(); }

    function runImport() {
        var ready = importable(evaluate());
        if (!ready.length) return;
        var result = window.CharacterCreationCommands.bulkCreateCharacters(ready.map(function (r) { return r.data; }));
        if (!result.success) {
            status('Nothing was added. ' + (result.reason || 'The import failed.'), 'bad');
            return;
        }
        reset();
        status('Added ' + ready.length + (ready.length === 1 ? ' character.' : ' characters.'), 'ok');
    }

    function downloadTemplate() {
        var csv = '\uFEFF' + FIELDS.map(function (f) { return f.label; }).join(',') + '\r\n';
        var link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        link.download = 'worldbuilder_character_template.csv';
        link.click();
        URL.revokeObjectURL(link.href);
    }

    document.addEventListener('DOMContentLoaded', function () {
        $('importBtn').addEventListener('click', function () { $('biFile').click(); });
        $('biChoose').addEventListener('click', function () { $('biFile').click(); });
        $('exportBtn').addEventListener('click', downloadTemplate);
        $('biFile').addEventListener('change', async function () {
            var file = this.files[0];
            this.value = '';
            if (!file) return;
            fileName = file.name;
            try { load(await window.SpreadsheetReader.read(file)); }
            catch (error) { reset(); status(error.message || 'Could not read the file.', 'bad'); }
        });
        $('biReview').addEventListener('change', function (e) {
            var key = e.target.getAttribute('data-map');
            if (key) mapping[key] = Number(e.target.value);
            else if (e.target.id === 'biDupes') includeDuplicates = e.target.checked;
            else return;
            render();
        });
        $('biReview').addEventListener('click', function (e) {
            if (e.target.id === 'biImport') runImport();
        });
    });
})();
