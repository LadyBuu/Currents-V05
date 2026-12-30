/**
 * STILL WATERS - EDUCATION DEGREE PROGRAMMES
 *
 * Institution-owned degree programmes and Hollow Manager timetable import.
 * A degree owns its year-by-year curriculum and timetable; the institution's
 * ordinary curriculum remains independent.
 */
(function () {
    'use strict';

    function _state() {
        if (!window.EducationState || !window.EducationState.getInstitution ||
            !window.EducationState._updateInstitution) {
            throw new Error('EducationDegrees requires EducationState.');
        }
        return window.EducationState;
    }

    function _id(prefix) {
        if (typeof window.generateId !== 'function') {
            throw new Error('EducationDegrees requires generateId.');
        }
        return window.generateId(prefix);
    }

    function _clone(value) {
        return JSON.parse(JSON.stringify(value));
    }

    function _esc(value) {
        if (typeof window.escapeHtml === 'function') return window.escapeHtml(value);
        return String(value === null || value === undefined ? '' : value)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function _toast(message, type) {
        if (typeof window._showToast === 'function') window._showToast(message, type);
        else if (typeof window.showToast === 'function') window.showToast(message, type);
    }

    function _persist() {
        if (window.EducationCommands &&
            typeof window.EducationCommands.persist === 'function') {
            return window.EducationCommands.persist();
        }
        if (typeof window.saveMasterData === 'function') {
            window.saveMasterData();
            return true;
        }
        return false;
    }

    function _institution(institutionId) {
        return _state().getInstitution(institutionId);
    }

    function _normaliseDiscipline(raw, index) {
        if (!raw || typeof raw.name !== 'string' || !raw.name.trim()) {
            throw new Error('Every discipline needs a name.');
        }
        var semester = raw.semester || 'full-year';
        if (['full-year', 'semester-1', 'semester-2'].indexOf(semester) === -1) {
            throw new Error('Invalid semester for ' + raw.name + '.');
        }
        var year = raw.year === null || raw.year === undefined || raw.year === ''
            ? null : Number(raw.year);
        if (year !== null && (!Number.isInteger(year) || year < 1)) {
            throw new Error('Invalid academic year for ' + raw.name + '.');
        }
        var credits = Number(raw.credits || 0);
        var weeklyHours = Number(raw.weeklyHours || 0);
        var yearlyHours = raw.yearlyHours === null || raw.yearlyHours === undefined ||
            raw.yearlyHours === '' ? null : Number(raw.yearlyHours);
        if (!Number.isFinite(credits) || credits < 0 ||
            !Number.isFinite(weeklyHours) || weeklyHours < 0 ||
            (yearlyHours !== null && (!Number.isFinite(yearlyHours) || yearlyHours < 0))) {
            throw new Error('Hours and credits must be non-negative numbers for ' + raw.name + '.');
        }
        return {
            id: String(raw.id || ('course_' + index + '_' + Date.now())),
            type: raw.type || 'subject',
            name: raw.name.trim(),
            year: year,
            semester: semester,
            classType: raw.classType === 'optional' ? 'optional' : 'common',
            credits: credits,
            weeklyHours: weeklyHours,
            yearlyHours: yearlyHours,
            color: ['lilac', 'blue', 'mint', 'peach', 'rose', 'yellow'].indexOf(raw.color) !== -1 ? raw.color : 'lilac'
        };
    }

    function _normaliseSlot(raw, disciplineIds, index) {
        if (!raw || !disciplineIds[String(raw.disciplineId)]) {
            throw new Error('A timetable session refers to a missing discipline.');
        }
        var day = Number(raw.day);
        var duration = Number(raw.duration);
        var startMinutes = typeof raw.start === 'string' &&
            /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.start)
            ? Number(raw.start.slice(0, 2)) * 60 + Number(raw.start.slice(3, 5))
            : NaN;
        if (!Number.isInteger(day) || day < 1 || day > 7 ||
            !Number.isFinite(startMinutes) || startMinutes < 420 ||
            startMinutes >= 1380 || startMinutes % 30 !== 0 ||
            !Number.isFinite(duration) || duration < 0.5 || duration > 12 ||
            duration * 2 !== Math.round(duration * 2) ||
            startMinutes + duration * 60 > 1380) {
            throw new Error('A timetable session has an invalid day, start time or duration.');
        }
        return {
            id: String(raw.id || ('session_' + index + '_' + Date.now())),
            disciplineId: String(raw.disciplineId),
            day: day,
            start: raw.start,
            duration: duration
        };
    }

    function _normaliseDegree(raw) {
        raw = raw || {};
        var duration = Number(raw.durationYears || 1);
        if (!Number.isInteger(duration) || duration < 1 || duration > 20) {
            throw new Error('Degree duration must be between 1 and 20 years.');
        }
        var years = [];
        var sourceYears = Array.isArray(raw.years) ? raw.years : [];
        for (var y = 1; y <= duration; y++) {
            var source = null;
            for (var i = 0; i < sourceYears.length; i++) {
                if (Number(sourceYears[i].year) === y) { source = sourceYears[i]; break; }
            }
            source = source || {};
            var disciplines = Array.isArray(source.disciplines) ? source.disciplines : [];
            var normalised = [];
            var ids = {};
            for (var d = 0; d < disciplines.length; d++) {
                var item = _normaliseDiscipline(disciplines[d], d);
                if (item.year !== null && item.year !== y) {
                    throw new Error('Discipline "' + item.name + '" is assigned to the wrong degree year.');
                }
                item.year = y;
                var academicWeeks = Number(raw.academicWeeksPerYear);
                if (item.yearlyHours === null && Number.isInteger(academicWeeks) && academicWeeks >= 1 && academicWeeks <= 52) {
                    item.yearlyHours = item.weeklyHours * academicWeeks;
                }
                if (ids[item.id]) item.id = item.id + '_' + d;
                ids[item.id] = true;
                normalised.push(item);
            }
            var idIndex = {};
            normalised.forEach(function (item) { idIndex[item.id] = true; });
            var slots = Array.isArray(source.slots) ? source.slots : [];
            var normalisedSlots = [];
            for (var s = 0; s < slots.length; s++) {
                normalisedSlots.push(_normaliseSlot(slots[s], idIndex, s));
            }
            for (var a = 0; a < normalisedSlots.length; a++) {
                for (var b = a + 1; b < normalisedSlots.length; b++) {
                    var first = normalisedSlots[a];
                    var second = normalisedSlots[b];
                    if (first.day !== second.day) continue;
                    var firstDiscipline = normalised.filter(function (item) { return item.id === first.disciplineId; })[0];
                    var secondDiscipline = normalised.filter(function (item) { return item.id === second.disciplineId; })[0];
                    if (firstDiscipline && secondDiscipline &&
                        firstDiscipline.semester !== 'full-year' &&
                        secondDiscipline.semester !== 'full-year' &&
                        firstDiscipline.semester !== secondDiscipline.semester) continue;
                    var firstStart = Number(first.start.slice(0, 2)) * 60 + Number(first.start.slice(3, 5));
                    var secondStart = Number(second.start.slice(0, 2)) * 60 + Number(second.start.slice(3, 5));
                    if (firstStart < secondStart + second.duration * 60 &&
                        secondStart < firstStart + first.duration * 60) {
                        throw new Error('Timetable sessions overlap in degree year ' + y + '.');
                    }
                }
            }
            years.push({ year: y, disciplines: normalised, slots: normalisedSlots });
        }
        var awards = Array.isArray(raw.awards) ? raw.awards.map(function (award) {
            var awardYear = Number(award && award.year);
            var level = String(award && award.qualificationLevel || '').trim();
            var title = String(award && award.qualificationTitle || '').trim();
            if (!Number.isInteger(awardYear) || awardYear < 1 || awardYear > duration || !level || !title) throw new Error('Each qualification award needs a valid programme year, level and title.');
            return { year: awardYear, qualificationLevel: level, qualificationTitle: title };
        }) : [];
        awards.sort(function (a, b) { return a.year - b.year; });
        for (var awardIndex = 1; awardIndex < awards.length; awardIndex++) {
            if (awards[awardIndex].year === awards[awardIndex - 1].year) throw new Error('Only one qualification award can be scheduled for each programme year.');
        }
        var finalLevel = String(raw.qualificationLevel || 'bachelors');
        var finalTitle = String(raw.qualificationTitle || raw.name || 'Bachelor').trim();
        if (!awards.length || awards[awards.length - 1].year !== duration) awards.push({ year: duration, qualificationLevel: finalLevel, qualificationTitle: finalTitle });
        else { finalLevel = awards[awards.length - 1].qualificationLevel; finalTitle = awards[awards.length - 1].qualificationTitle; }
        var academicWeeksValue = raw.academicWeeksPerYear === null || raw.academicWeeksPerYear === undefined || raw.academicWeeksPerYear === ''
            ? null : Number(raw.academicWeeksPerYear);
        if (academicWeeksValue !== null && (!Number.isInteger(academicWeeksValue) || academicWeeksValue < 1 || academicWeeksValue > 52)) {
            throw new Error('Academic weeks per year must be between 1 and 52.');
        }
        return {
            id: raw.id || _id('edudeg'),
            name: String(raw.name || 'Untitled degree').trim(),
            qualificationLevel: String(raw.qualificationLevel || 'bachelors'),
            qualificationTitle: finalTitle,
            awards: awards,
            durationYears: duration,
            academicWeeksPerYear: academicWeeksValue,
            years: years,
            createdAt: raw.createdAt || Date.now(),
            updatedAt: Date.now()
        };
    }

    function _write(institutionId, degrees) {
        var result = _state()._updateInstitution(institutionId, { degrees: degrees });
        if (!result) return { success: false, reason: 'Institution could not be updated.' };
        var persisted = _persist();
        return {
            success: true,
            persisted: persisted !== false,
            institutionId: institutionId,
            degrees: _clone(degrees)
        };
    }

    function getDegrees(institutionId) {
        var inst = _institution(institutionId);
        return inst && Array.isArray(inst.degrees) ? _clone(inst.degrees) : [];
    }

    function createDegree(institutionId, options) {
        options = options || {};
        var inst = _institution(institutionId);
        if (!inst) return { success: false, reason: 'Institution not found.' };
        if (!options.name || !String(options.name).trim()) {
            return { success: false, reason: 'Degree name is required.' };
        }
        var degrees = Array.isArray(inst.degrees) ? _clone(inst.degrees) : [];
        var degree;
        try {
            degree = _normaliseDegree(Object.assign({}, options, {
                id: _id('edudeg'),
                name: String(options.name).trim()
            }));
        } catch (error) {
            return { success: false, reason: error.message };
        }
        if (degrees.some(function (item) {
            return item.name.toLowerCase() === degree.name.toLowerCase();
        })) return { success: false, reason: 'A degree with that name already exists.' };
        degrees.push(degree);
        var result = _write(institutionId, degrees);
        result.degree = _clone(degree);
        return result;
    }

    function updateDegree(institutionId, degreeId, updates) {
        var inst = _institution(institutionId);
        if (!inst) return { success: false, reason: 'Institution not found.' };
        var degrees = Array.isArray(inst.degrees) ? _clone(inst.degrees) : [];
        var index = degrees.findIndex(function (item) { return item.id === degreeId; });
        if (index === -1) return { success: false, reason: 'Degree not found.' };
        var candidate = Object.assign({}, degrees[index], updates || {}, { id: degreeId });
        var nextDuration = Number(candidate.durationYears || 1);
        if (nextDuration < degrees[index].durationYears) {
            var populatedLaterYear = degrees[index].years.some(function (year) {
                return year.year > nextDuration &&
                    ((year.disciplines && year.disciplines.length) || (year.slots && year.slots.length));
            });
            if (populatedLaterYear) return { success: false, reason: 'Move or remove the later-year curriculum before shortening this degree.' };
        }
        try { degrees[index] = _normaliseDegree(candidate); }
        catch (error) { return { success: false, reason: error.message }; }
        var result = _write(institutionId, degrees);
        result.degree = _clone(degrees[index]);
        return result;
    }

    function deleteDegree(institutionId, degreeId) {
        var inst = _institution(institutionId);
        if (!inst) return { success: false, reason: 'Institution not found.' };
        var degrees = Array.isArray(inst.degrees) ? _clone(inst.degrees) : [];
        var before = degrees.length;
        degrees = degrees.filter(function (item) { return item.id !== degreeId; });
        if (degrees.length === before) return { success: false, reason: 'Degree not found.' };
        var enrolled = (inst.students || []).filter(function (student) {
            return student && student.degreeId === degreeId && !student.graduated;
        });
        if (enrolled.length) {
            return { success: false, reason: 'This degree still has enrolled students. Transfer or withdraw them before deleting it.' };
        }
        return _write(institutionId, degrees);
    }

    function _findPlan(payload, planId) {
        if (!payload || payload.app !== 'discipline-timetable' || Number(payload.version) !== 1) {
            throw new Error('This is not a supported Hollow Manager Discipline Timetable export.');
        }
        if (payload.exportScope === 'all-data') {
            if (!Array.isArray(payload.degrees) || !payload.degrees.length) {
                throw new Error('The export contains no degree plans.');
            }
            var selected = null;
            for (var i = 0; i < payload.degrees.length; i++) {
                if (payload.degrees[i] && payload.degrees[i].id === planId) {
                    selected = payload.degrees[i];
                    break;
                }
            }
            if (!selected) throw new Error('Choose a degree plan from the imported file.');
            var plan = selected.plan || {};
            return {
                degreeName: selected.name || plan.degreeName || '',
                disciplines: plan.disciplines || [],
                slots: plan.slots || [],
                exportScope: 'degree'
            };
        }
        if (!Array.isArray(payload.disciplines) || !Array.isArray(payload.slots)) {
            throw new Error('The timetable export is missing disciplines or sessions.');
        }
        return payload;
    }

    function importTimetable(institutionId, degreeId, payload, planId) {
        var inst = _institution(institutionId);
        if (!inst) return { success: false, reason: 'Institution not found.' };
        var degrees = Array.isArray(inst.degrees) ? _clone(inst.degrees) : [];
        var degreeIndex = degrees.findIndex(function (item) { return item.id === degreeId; });
        if (degreeIndex === -1) return { success: false, reason: 'Degree not found.' };
        try {
            var incoming = _findPlan(payload, planId);
            var incomingDisciplines = incoming.disciplines || [];
            var incomingSlots = incoming.slots || [];
            var isTimetable = incoming.exportScope === 'timetable';
            var importedYears = {};
            var existing = degrees[degreeIndex];
            var duration = existing.durationYears;
            incomingDisciplines.forEach(function (item) {
                if (item.year !== null && item.year !== undefined) {
                    if (!Number.isInteger(Number(item.year)) || Number(item.year) < 1) {
                        throw new Error('Invalid year on discipline "' + item.name + '".');
                    }
                    duration = Math.max(duration, Number(item.year));
                }
            });
            if (duration > 20) throw new Error('Imported plan exceeds the 20-year degree limit.');
            var byYear = {};
            existing.years.forEach(function (year) { byYear[year.year] = year; });
            var sourceById = {};
            incomingDisciplines.forEach(function (item, index) {
                var normalised = _normaliseDiscipline(item, index);
                var year = normalised.year || (incoming.exportScope === 'timetable' && incoming.scopeYear ? Number(incoming.scopeYear) : 1);
                normalised.year = year;
                importedYears[year] = true;
                if (!byYear[year]) byYear[year] = { year: year, disciplines: [], slots: [] };
                sourceById[String(item.id)] = normalised.id;
                var list = byYear[year].disciplines;
                var prior = list.findIndex(function (current) { return current.id === normalised.id; });
                if (prior === -1) list.push(normalised);
                else list[prior] = normalised;
            });
            var incomingSlotYears = {};
            incomingSlots.forEach(function (slot, index) {
                var discipline = null;
                for (var y = 0; y < duration; y++) {
                    var yearData = byYear[y + 1];
                    if (!yearData) continue;
                    discipline = yearData.disciplines.find(function (item) {
                        return item.id === (sourceById[String(slot.disciplineId)] || String(slot.disciplineId));
                    });
                    if (discipline) break;
                }
                if (!discipline) throw new Error('A session refers to an unknown imported discipline.');
                var year = discipline.year || 1;
                var target = byYear[year];
                var slotCopy = Object.assign({}, slot, {
                    disciplineId: discipline.id,
                    id: String(slot.id || ('session_' + index + '_' + Date.now()))
                });
                var normalisedSlot = _normaliseSlot(slotCopy, (function () {
                    var ids = {};
                    target.disciplines.forEach(function (item) { ids[item.id] = true; });
                    return ids;
                })(), index);
                var conflict = target.slots.some(function (other) {
                    if (other.day !== normalisedSlot.day) return false;
                    var otherDiscipline = target.disciplines.filter(function (item) { return item.id === other.disciplineId; })[0];
                    if (otherDiscipline && discipline.semester !== 'full-year' &&
                        otherDiscipline.semester !== 'full-year' &&
                        discipline.semester !== otherDiscipline.semester) return false;
                    var a = Number(normalisedSlot.start.slice(0, 2)) * 60 + Number(normalisedSlot.start.slice(3, 5));
                    var b = Number(other.start.slice(0, 2)) * 60 + Number(other.start.slice(3, 5));
                    return a < b + Number(other.duration) * 60 &&
                        b < a + Number(normalisedSlot.duration) * 60;
                });
                if (!conflict) target.slots.push(normalisedSlot);
                else throw new Error('The imported timetable contains overlapping sessions in year ' + year + '.');
                incomingSlotYears[year] = true;
            });
            for (var y = 1; y <= duration; y++) {
                if (!byYear[y]) byYear[y] = { year: y, disciplines: [], slots: [] };
            }
            existing.years = [];
            for (var yearNumber = 1; yearNumber <= duration; yearNumber++) {
                var row = byYear[yearNumber];
                row.disciplines.sort(function (a, b) { return a.name.localeCompare(b.name); });
                existing.years.push(row);
            }
            existing.durationYears = duration;
            if (incoming.degreeName && (!existing.name || existing.name === 'Untitled degree')) {
                existing.name = incoming.degreeName;
            }
            degrees[degreeIndex] = _normaliseDegree(existing);
            var result = _write(institutionId, degrees);
            result.importedDisciplines = incomingDisciplines.length;
            result.importedSessions = incomingSlots.length;
            result.durationYears = duration;
            return result;
        } catch (error) {
            return { success: false, reason: error.message };
        }
    }


    function addDiscipline(institutionId, degreeId, rawDiscipline) {
        var inst = _institution(institutionId);
        if (!inst) return { success: false, reason: 'Institution not found.' };
        var degrees = Array.isArray(inst.degrees) ? _clone(inst.degrees) : [];
        var degree = degrees.filter(function (item) { return item.id === degreeId; })[0];
        if (!degree) return { success: false, reason: 'Degree not found.' };
        try {
            var discipline = _normaliseDiscipline(rawDiscipline, Date.now());
            var year = discipline.year || 1;
            if (discipline.yearlyHours === null && Number.isInteger(degree.academicWeeksPerYear)) {
                discipline.yearlyHours = discipline.weeklyHours * degree.academicWeeksPerYear;
            }
            if (year > degree.durationYears) return { success: false, reason: 'Class year exceeds the degree duration.' };
            var yearPlan = degree.years.filter(function (item) { return item.year === year; })[0];
            if (yearPlan.disciplines.some(function (item) { return item.id === discipline.id; })) {
                return { success: false, reason: 'A class with that ID already exists in this year.' };
            }
            yearPlan.disciplines.push(discipline);
            var result = _write(institutionId, degrees);
            result.discipline = _clone(discipline);
            return result;
        } catch (error) {
            return { success: false, reason: error.message };
        }
    }

    function addSession(institutionId, degreeId, year, rawSlot) {
        var inst = _institution(institutionId);
        if (!inst) return { success: false, reason: 'Institution not found.' };
        var degrees = Array.isArray(inst.degrees) ? _clone(inst.degrees) : [];
        var degree = degrees.filter(function (item) { return item.id === degreeId; })[0];
        if (!degree) return { success: false, reason: 'Degree not found.' };
        var yearPlan = degree.years.filter(function (item) { return item.year === Number(year); })[0];
        if (!yearPlan) return { success: false, reason: 'Degree year not found.' };
        try {
            var ids = {};
            yearPlan.disciplines.forEach(function (item) { ids[item.id] = true; });
            var slot = _normaliseSlot(rawSlot, ids, yearPlan.slots.length);
            var discipline = yearPlan.disciplines.filter(function (item) {
                return item.id === slot.disciplineId;
            })[0];
            var start = Number(slot.start.slice(0, 2)) * 60 + Number(slot.start.slice(3, 5));
            var end = start + slot.duration * 60;
            var conflict = yearPlan.slots.some(function (other) {
                var otherDiscipline = yearPlan.disciplines.filter(function (item) {
                    return item.id === other.disciplineId;
                })[0];
                if (!otherDiscipline || !discipline || other.day !== slot.day) return false;
                var semestersOverlap = discipline.semester === 'full-year' ||
                    otherDiscipline.semester === 'full-year' ||
                    discipline.semester === otherDiscipline.semester;
                if (!semestersOverlap) return false;
                var otherStart = Number(other.start.slice(0, 2)) * 60 + Number(other.start.slice(3, 5));
                return start < otherStart + other.duration * 60 &&
                    otherStart < end;
            });
            if (conflict) return { success: false, reason: 'This session overlaps another class in the same semester.' };
            yearPlan.slots.push(slot);
            var result = _write(institutionId, degrees);
            result.slot = _clone(slot);
            return result;
        } catch (error) {
            return { success: false, reason: error.message };
        }
    }

    function removeSession(institutionId, degreeId, year, slotId) {
        var inst = _institution(institutionId);
        if (!inst) return { success: false, reason: 'Institution not found.' };
        var degrees = Array.isArray(inst.degrees) ? _clone(inst.degrees) : [];
        var degree = degrees.filter(function (item) { return item.id === degreeId; })[0];
        if (!degree) return { success: false, reason: 'Degree not found.' };
        var yearPlan = degree.years.filter(function (item) { return item.year === Number(year); })[0];
        if (!yearPlan) return { success: false, reason: 'Degree year not found.' };
        var before = yearPlan.slots.length;
        yearPlan.slots = yearPlan.slots.filter(function (item) { return item.id !== slotId; });
        if (yearPlan.slots.length === before) return { success: false, reason: 'Timetable session not found.' };
        return _write(institutionId, degrees);
    }

    function _openModal(options) {
        if (typeof window.openModal !== 'function') {
            throw new Error('Education degree manager requires openModal.');
        }
        return window.openModal(options);
    }

    function openManager(institutionId, onSuccess) {
        var inst = _institution(institutionId);
        if (!inst) { _toast('Institution not found.', 'error'); return; }
        var degrees = getDegrees(institutionId);
        var content =
            '<div class="edu-degree-manager">' +
            '<p class="text-muted text-sm">Degree programmes are independent of the institution-wide curriculum. Each programme has its own duration, qualification and year-specific curriculum.</p>' +
            '<div id="eduDegreeList">' + _renderDegreeCards(degrees) + '</div>' +
            '<div class="education-panel education-panel-spaced">' +
            '<div class="education-section-label">Create degree</div>' +
            '<label class="modal-field-label">Programme name<input id="eduDegreeName" class="modal-field" maxlength="100" placeholder="e.g. Bachelor of Medicine"></label>' +
            '<div class="education-two-column">' +
            '<label class="modal-field-label">Qualification<select id="eduDegreeLevel" class="modal-field"><option value="certificate">Certificate</option><option value="diploma">Diploma</option><option value="associate">Associate degree</option><option value="bachelors" selected>Bachelor\'s</option><option value="masters">Master\'s</option><option value="doctorate">Doctorate</option><option value="other">Other</option></select></label>' +
            '<label class="modal-field-label">Duration (years)<input id="eduDegreeDuration" class="modal-field" type="number" min="1" max="20" step="1" value="3"></label>' +
            '</div>' +
            '<label class="modal-field-label">Final award title<input id="eduDegreeAward" class="modal-field" maxlength="120" placeholder="e.g. Master of Science"></label>' +
            '<label class="modal-field-label">Earlier mandatory awards (one per line: year | level | title)<textarea id="eduDegreeAwards" class="modal-field" rows="3" placeholder="3 | bachelors | Bachelor of Science"></textarea></label>' +
            '<label class="modal-field-label">Academic weeks per year (optional)<input id="eduDegreeWeeks" class="modal-field" type="number" min="1" max="52" step="1" placeholder="Only needed to calculate yearly hours"></label>' +
            '<div class="edu-degree-manager-actions">' +
            '<button type="button" class="btn btn-primary" id="eduDegreeCreate">Create programme</button>' +
            '<button type="button" class="btn" id="eduDegreeClose">Close</button>' +
            '</div>' +
            '</div>' +
            '<input type="file" id="eduDegreeImportFile" accept=".json,application/json" hidden>' +
            '<div id="eduDegreeImportChoice" hidden></div>' +
            '</div>';

        function refresh() {
            var list = document.getElementById('eduDegreeList');
            if (list) list.innerHTML = _renderDegreeCards(getDegrees(institutionId));
        }

        _openModal({
            titleHtml: 'Degree programmes · ' + _esc(inst.name),
            contentHtml: content,
            confirmText: '',
            cancelText: '',
            onMount: function (modalEl) {
                var pending = null;
                modalEl.addEventListener('click', function (event) {
                    var button = event.target.closest('button');
                    if (!button) return;
                    if (button.id === 'eduDegreeClose') {
                        if (typeof window.closeTopModal === 'function') window.closeTopModal();
                    } else if (button.id === 'eduDegreeCreate') {
                        var name = modalEl.querySelector('#eduDegreeName').value.trim();
                        var level = modalEl.querySelector('#eduDegreeLevel').value;
                        var duration = Number(modalEl.querySelector('#eduDegreeDuration').value);
                        var award = modalEl.querySelector('#eduDegreeAward').value.trim();
                        var weeks = modalEl.querySelector('#eduDegreeWeeks').value;
                        var result = createDegree(institutionId, {
                            name: name,
                            qualificationLevel: level,
                            qualificationTitle: award || name,
                            awards: _parseAwardLines(modalEl.querySelector('#eduDegreeAwards').value, duration, level, award || name),
                            durationYears: duration,
                            academicWeeksPerYear: weeks ? Number(weeks) : null
                        });
                        if (!result.success) { _toast(result.reason, 'error'); return; }
                        _toast('Degree programme created.', 'success');
                        refresh();
                        if (typeof onSuccess === 'function') onSuccess();
                    } else if (button.hasAttribute('data-degree-delete')) {
                        var degreeId = button.getAttribute('data-degree-delete');
                        var target = getDegrees(institutionId).filter(function (d) { return d.id === degreeId; })[0];
                        if (!target || !window.confirm('Delete "' + target.name + '"?')) return;
                        var deleted = deleteDegree(institutionId, degreeId);
                        if (!deleted.success) { _toast(deleted.reason, 'error'); return; }
                        _toast('Degree deleted.', 'success');
                        refresh();
                    } else if (button.hasAttribute('data-degree-import')) {
                        modalEl.querySelector('#eduDegreeImportFile').dataset.degreeId =
                            button.getAttribute('data-degree-import');
                        modalEl.querySelector('#eduDegreeImportFile').click();
                    } else if (button.id === 'eduDegreeApplyImport') {
                        if (!pending) return;
                        var planSelect = modalEl.querySelector('#eduDegreePlanSelect');
                        var planId = planSelect ? planSelect.value : null;
                        var applied = importTimetable(institutionId, pending.degreeId, pending.payload, planId);
                        if (!applied.success) { _toast(applied.reason, 'error'); return; }
                        _toast('Imported ' + applied.importedDisciplines + ' classes and ' +
                            applied.importedSessions + ' timetable sessions.', 'success');
                        pending = null;
                        modalEl.querySelector('#eduDegreeImportChoice').hidden = true;
                        refresh();
                        if (typeof onSuccess === 'function') onSuccess();
                    } else if (button.hasAttribute('data-degree-edit')) {
                        var editId = button.getAttribute('data-degree-edit');
                        var selected = getDegrees(institutionId).filter(function (d) { return d.id === editId; })[0];
                        if (selected) _openDegreeEditor(institutionId, selected, function () {
                            refresh();
                        });
                    }
                });
                modalEl.querySelector('#eduDegreeImportFile').addEventListener('change', function (event) {
                    var file = event.target.files && event.target.files[0];
                    event.target.value = '';
                    if (!file) return;
                    file.text().then(function (text) {
                        var payload = JSON.parse(text);
                        if (!payload || payload.app !== 'discipline-timetable') {
                            throw new Error('Choose a Hollow Manager Discipline Timetable JSON export.');
                        }
                        pending = { degreeId: modalEl.querySelector('#eduDegreeImportFile').dataset.degreeId, payload: payload };
                        var choice = modalEl.querySelector('#eduDegreeImportChoice');
                        var options = '';
                        if (payload.exportScope === 'all-data') {
                            if (!Array.isArray(payload.degrees) || !payload.degrees.length) {
                                throw new Error('The all-data export contains no degree plans.');
                            }
                            options = '<label class="modal-field-label">Choose exported degree<select id="eduDegreePlanSelect" class="modal-field">' +
                                payload.degrees.map(function (degree) {
                                    return '<option value="' + _esc(degree.id) + '">' +
                                        _esc(degree.name || (degree.plan && degree.plan.degreeName) || 'Untitled degree') +
                                        '</option>';
                                }).join('') + '</select></label>';
                        }
                        choice.innerHTML = options +
                            '<p class="text-muted text-sm">The import will add or update matching class IDs and append the exported weekly sessions to their academic years.</p>' +
                            '<button type="button" class="btn btn-primary" id="eduDegreeApplyImport">⤒ Import into this degree</button>';
                        choice.hidden = false;
                    }).catch(function (error) {
                        _toast('Could not read timetable export: ' + error.message, 'error');
                    });
                });
            },
            onConfirm: function () {
                if (typeof onSuccess === 'function') onSuccess();
                return true;
            }
        });
    }

    function _parseAwardLines(value, duration, finalLevel, finalTitle) {
        var awards = [];
        String(value || '').split(/\r?\n/).forEach(function (line) {
            if (!line.trim()) return;
            var parts = line.split('|').map(function (part) { return part.trim(); });
            if (parts.length !== 3) {
                awards.push({ year: NaN, qualificationLevel: '', qualificationTitle: '' });
                return;
            }
            awards.push({ year: Number(parts[0]), qualificationLevel: parts[1], qualificationTitle: parts[2] });
        });
        awards.push({ year: duration, qualificationLevel: finalLevel, qualificationTitle: finalTitle });
        return awards;
    }

    function _renderDegreeCards(degrees) {
        if (!degrees.length) return '<div class="education-empty-state">No degree programmes yet.</div>';
        return degrees.map(function (degree) {
            var count = degree.years.reduce(function (n, year) { return n + year.disciplines.length; }, 0);
            var credits = degree.years.reduce(function (n, year) {
                return n + year.disciplines.reduce(function (sum, item) { return sum + item.credits; }, 0);
            }, 0);
            return '<div class="education-panel education-panel-spaced">' +
                '<div class="edu-degree-card-head"><strong>' + _esc(degree.name) + '</strong>' +
                '<span class="text-muted text-sm">' + _esc(degree.qualificationTitle) + '</span></div>' +
                '<div class="text-muted text-sm">' + (degree.awards || []).length + ' qualification award stage(s)</div>' +
                '<div class="text-muted text-sm">' + degree.durationYears + ' years · ' +
                count + ' classes · ' + credits + ' ECTS</div>' +
                '<div class="education-details-actions">' +
                '<button type="button" class="btn" data-degree-edit="' + _esc(degree.id) + '">Edit programme</button>' +
                '<button type="button" class="btn" data-degree-import="' + _esc(degree.id) + '">⤒ Import timetable</button>' +
                '<button type="button" class="btn danger" data-degree-delete="' + _esc(degree.id) + '">Delete</button>' +
                '</div></div>';
        }).join('');
    }

    function _openDegreeEditor(institutionId, degree, onSuccess) {
        var content =
            '<div class="edu-degree-editor">' +
            '<label class="modal-field-label">Programme name<input id="eduDegreeEditName" class="modal-field" value="' + _esc(degree.name) + '"></label>' +
            '<div class="education-two-column">' +
            '<label class="modal-field-label">Qualification<select id="eduDegreeEditLevel" class="modal-field">' +
            ['certificate','diploma','associate','bachelors','masters','doctorate','other'].map(function (level) {
                return '<option value="' + level + '"' + (degree.qualificationLevel === level ? ' selected' : '') + '>' +
                    level.charAt(0).toUpperCase() + level.slice(1) + '</option>';
            }).join('') + '</select></label>' +
            '<label class="modal-field-label">Duration (years)<input id="eduDegreeEditDuration" class="modal-field" type="number" min="1" max="20" value="' + degree.durationYears + '"></label>' +
            '</div>' +
            '<label class="modal-field-label">Final award title<input id="eduDegreeEditAward" class="modal-field" value="' + _esc(degree.qualificationTitle) + '"></label>' +
            '<label class="modal-field-label">Earlier mandatory awards (one per line: year | level | title)<textarea id="eduDegreeEditAwards" class="modal-field" rows="4">' + _esc((degree.awards || []).filter(function (a) { return a.year < degree.durationYears; }).map(function (a) { return a.year + ' | ' + a.qualificationLevel + ' | ' + a.qualificationTitle; }).join('\n')) + '</textarea></label>' +
            '<label class="modal-field-label">Academic weeks per year<input id="eduDegreeEditWeeks" class="modal-field" type="number" min="1" max="52" value="' + (degree.academicWeeksPerYear || '') + '" placeholder="Optional"></label>' +
            '<div class="education-section-label">Year-by-year curriculum and timetable</div>' +
            degree.years.map(function (year) {
                var weekly = year.disciplines.reduce(function (sum, item) { return sum + item.weeklyHours; }, 0);
                var yearly = year.disciplines.reduce(function (sum, item) { return sum + (item.yearlyHours || 0); }, 0);
                var credits = year.disciplines.reduce(function (sum, item) { return sum + item.credits; }, 0);
                function semesterSummary(semester) {
                    var relevant = year.disciplines.filter(function (item) {
                        return item.semester === 'full-year' || item.semester === semester;
                    });
                    var ids = {};
                    relevant.forEach(function (item) { ids[item.id] = true; });
                    var target = relevant.reduce(function (sum, item) { return sum + item.weeklyHours; }, 0);
                    var scheduled = year.slots.filter(function (slot) { return !!ids[slot.disciplineId]; })
                        .reduce(function (sum, slot) { return sum + slot.duration; }, 0);
                    var ects = relevant.reduce(function (sum, item) { return sum + item.credits; }, 0);
                    return semester.replace('semester-', 'S') + ': ' + ects + ' ECTS · ' + target + 'h target/week · ' + scheduled + 'h scheduled/week';
                }
                var sessions = year.slots.map(function (slot) {
                    var subject = year.disciplines.filter(function (item) { return item.id === slot.disciplineId; })[0];
                    var days = ['','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
                    return '<div class="edu-degree-session">' + _esc(subject ? subject.name : 'Unknown class') +
                        ' · ' + days[slot.day] + ' ' + _esc(slot.start) + ' · ' + slot.duration + 'h ' +
                        '<span><button type="button" class="btn" data-edit-session="' + _esc(slot.id) + '" data-year="' + year.year + '">Edit</button> ' +
                        '<label><input type="checkbox" class="edu-degree-remove-session" value="' + _esc(slot.id) + '" data-year="' + year.year + '"> Remove</label></span></div>';
                }).join('');
                return '<section class="education-panel education-panel-spaced"><strong>Year ' + year.year + '</strong>' +
                    '<div class="text-muted text-sm">' + credits + ' ECTS total · ' + weekly + 'h/week total' +
                    (yearly ? ' · ' + yearly + 'h/year specified' : '') + '</div>' +
                    '<div class="text-muted text-sm">' + _esc(semesterSummary('semester-1')) + '</div>' +
                    '<div class="text-muted text-sm">' + _esc(semesterSummary('semester-2')) + '</div>' +
                    (year.disciplines.length ? '<div class="education-chip-list">' +
                        year.disciplines.map(function (item) {
                            return '<span class="education-curriculum-chip edu-degree-course--' + _esc(item.color) + '">' +
                                '<strong>' + _esc(item.name) + '</strong> · ' + item.credits + ' ECTS · ' + item.weeklyHours + 'h/week' +
                                (item.yearlyHours === null ? '' : ' · ' + item.yearlyHours + 'h/year') +
                                ' · ' + _esc(item.semester) + ' · ' + _esc(item.classType) +
                                ' <button type="button" class="btn" data-edit-discipline="' + _esc(item.id) + '" data-year="' + year.year + '">Edit</button>' +
                                ' <label><input type="checkbox" class="edu-degree-remove-discipline" value="' + _esc(item.id) + '" data-year="' + year.year + '"> Remove</label></span>';
                        }).join('') + '</div>' : '<span class="text-muted text-sm">No classes assigned.</span>') +
                    (sessions ? '<div class="edu-degree-session-list">' + sessions + '</div>' : '<div class="text-muted text-sm">No timetable sessions.</div>') +
                    '</section>';
            }).join('') +
            '<section class="education-panel education-panel-spaced">' +
            '<div class="education-section-label">Add or edit class</div>' +
            '<input type="hidden" id="eduDegreeEditDisciplineId" value="">' +
            '<input type="hidden" id="eduDegreeEditDisciplineYear" value="">' +
            '<div class="education-two-column">' +
            '<label class="modal-field-label">Colour<select id="eduDegreeClassColor" class="modal-field"><option value="lilac">Lilac</option><option value="blue">Blue</option><option value="mint">Mint</option><option value="peach">Peach</option><option value="rose">Rose</option><option value="yellow">Yellow</option></select></label>' +
            '<label class="modal-field-label">Year<select id="eduDegreeClassYear" class="modal-field">' +
                degree.years.map(function (year) { return '<option value="' + year.year + '">Year ' + year.year + '</option>'; }).join('') +
            '</select></label>' +
            '<label class="modal-field-label">Class name<input id="eduDegreeClassName" class="modal-field" maxlength="100" placeholder="e.g. Anatomy"></label>' +
            '</div>' +
            '<div class="education-two-column">' +
            '<label class="modal-field-label">Semester<select id="eduDegreeClassSemester" class="modal-field"><option value="full-year">Full year</option><option value="semester-1">Semester 1</option><option value="semester-2">Semester 2</option></select></label>' +
            '<label class="modal-field-label">Class type<select id="eduDegreeClassType" class="modal-field"><option value="common">Common</option><option value="optional">Optional</option></select></label>' +
            '</div>' +
            '<div class="education-two-column">' +
            '<label class="modal-field-label">ECTS credits<input id="eduDegreeClassCredits" class="modal-field" type="number" min="0" step="0.5" value="0"></label>' +
            '<label class="modal-field-label">Weekly hours<input id="eduDegreeClassWeekly" class="modal-field" type="number" min="0" step="0.5" value="0"></label>' +
            '<label class="modal-field-label">Yearly hours (optional)<input id="eduDegreeClassYearly" class="modal-field" type="number" min="0" step="0.5" placeholder="Not supplied by Hollow export"></label>' +
            '</div>' +
            '</section>' +
            '<section class="education-panel education-panel-spaced">' +
            '<div class="education-section-label">Add weekly timetable session</div>' +
            '<div class="education-two-column">' +
            '<label class="modal-field-label">Year<select id="eduDegreeSessionYear" class="modal-field">' +
                degree.years.map(function (year) { return '<option value="' + year.year + '">Year ' + year.year + '</option>'; }).join('') +
            '</select></label>' +
            '<label class="modal-field-label">Class<select id="eduDegreeSessionClass" class="modal-field"><option value="">Choose a class</option>' +
                degree.years.reduce(function (all, year) { return all.concat(year.disciplines); }, []).map(function (item) {
                    return '<option value="' + _esc(item.id) + '" data-year="' + item.year + '">' + _esc(item.name) + ' · Year ' + item.year + '</option>';
                }).join('') +
            '</select></label>' +
            '</div>' +
            '<div class="education-two-column">' +
            '<label class="modal-field-label">Day<select id="eduDegreeSessionDay" class="modal-field"><option value="1">Monday</option><option value="2">Tuesday</option><option value="3">Wednesday</option><option value="4">Thursday</option><option value="5">Friday</option><option value="6">Saturday</option><option value="7">Sunday</option></select></label>' +
            '<label class="modal-field-label">Start<input id="eduDegreeSessionStart" class="modal-field" type="time" step="1800" value="09:00"></label>' +
            '<input type="hidden" id="eduDegreeEditSessionId" value="">' +
            '<label class="modal-field-label">Duration (hours)<input id="eduDegreeSessionDuration" class="modal-field" type="number" min="0.5" max="12" step="0.5" value="1"></label>' +
            '</div>' +
            '</section>' +
            '</div>';
        _openModal({
            titleHtml: 'Edit degree · ' + _esc(degree.name),
            contentHtml: content,
            confirmText: 'Save programme',
            cancelText: 'Cancel',
            onMount: function (modalEl) {
                modalEl.addEventListener('click', function (event) {
                    var classButton = event.target.closest('[data-edit-discipline]');
                    if (classButton) {
                        var classId = classButton.getAttribute('data-edit-discipline');
                        var classYear = Number(classButton.getAttribute('data-year'));
                        var classPlan = degree.years.filter(function (item) { return item.year === classYear; })[0];
                        var classRecord = classPlan && classPlan.disciplines.filter(function (item) { return item.id === classId; })[0];
                        if (classRecord) {
                            modalEl.querySelector('#eduDegreeEditDisciplineId').value = classRecord.id;
                            modalEl.querySelector('#eduDegreeEditDisciplineYear').value = String(classYear);
                            modalEl.querySelector('#eduDegreeClassYear').value = String(classYear);
                            modalEl.querySelector('#eduDegreeClassName').value = classRecord.name;
                            modalEl.querySelector('#eduDegreeClassSemester').value = classRecord.semester;
                            modalEl.querySelector('#eduDegreeClassType').value = classRecord.classType;
                            modalEl.querySelector('#eduDegreeClassCredits').value = String(classRecord.credits);
                            modalEl.querySelector('#eduDegreeClassWeekly').value = String(classRecord.weeklyHours);
                            modalEl.querySelector('#eduDegreeClassYearly').value = classRecord.yearlyHours === null ? '' : String(classRecord.yearlyHours);
                            modalEl.querySelector('#eduDegreeClassColor').value = classRecord.color;
                        }
                        return;
                    }
                    var editButton = event.target.closest('[data-edit-session]');
                    if (!editButton) return;
                    var slotId = editButton.getAttribute('data-edit-session');
                    var yearNumber = Number(editButton.getAttribute('data-year'));
                    var yearPlan = degree.years.filter(function (item) { return item.year === yearNumber; })[0];
                    var slot = yearPlan && yearPlan.slots.filter(function (item) { return item.id === slotId; })[0];
                    if (!slot) return;
                    modalEl.querySelector('#eduDegreeSessionYear').value = String(yearNumber);
                    modalEl.querySelector('#eduDegreeSessionClass').value = slot.disciplineId;
                    modalEl.querySelector('#eduDegreeSessionDay').value = String(slot.day);
                    modalEl.querySelector('#eduDegreeSessionStart').value = slot.start;
                    modalEl.querySelector('#eduDegreeSessionDuration').value = String(slot.duration);
                    modalEl.querySelector('#eduDegreeEditSessionId').value = slot.id;
                });
            },
            onConfirm: function (modalEl) {
                var nextYears = _clone(degree.years);
                modalEl.querySelectorAll('.edu-degree-remove-discipline:checked').forEach(function (checkbox) {
                    var yearNumber = Number(checkbox.getAttribute('data-year'));
                    var row = nextYears.filter(function (item) { return item.year === yearNumber; })[0];
                    if (row) {
                        row.disciplines = row.disciplines.filter(function (item) { return item.id !== checkbox.value; });
                        row.slots = row.slots.filter(function (slot) { return slot.disciplineId !== checkbox.value; });
                    }
                });
                modalEl.querySelectorAll('.edu-degree-remove-session:checked').forEach(function (checkbox) {
                    var yearNumber = Number(checkbox.getAttribute('data-year'));
                    var row = nextYears.filter(function (item) { return item.year === yearNumber; })[0];
                    if (row) row.slots = row.slots.filter(function (slot) { return slot.id !== checkbox.value; });
                });
                var className = modalEl.querySelector('#eduDegreeClassName').value.trim();
                var editDisciplineId = modalEl.querySelector('#eduDegreeEditDisciplineId').value;
                if (className) {
                    var classYear = Number(modalEl.querySelector('#eduDegreeClassYear').value);
                    var classRow = nextYears.filter(function (item) { return item.year === classYear; })[0];
                    var credits = Number(modalEl.querySelector('#eduDegreeClassCredits').value);
                    var weeklyHours = Number(modalEl.querySelector('#eduDegreeClassWeekly').value);
                    var yearlyValue = modalEl.querySelector('#eduDegreeClassYearly').value;
                    var yearlyHours = yearlyValue === '' ? null : Number(yearlyValue);
                    if (!classRow || !Number.isFinite(credits) || credits < 0 ||
                        !Number.isFinite(weeklyHours) || weeklyHours < 0 ||
                        (yearlyHours !== null && (!Number.isFinite(yearlyHours) || yearlyHours < 0))) {
                        _toast('Check the class year, credits and workload values.', 'error');
                        return false;
                    }
                    var classRecord = {
                        id: editDisciplineId || _id('course'),
                        type: 'subject',
                        name: className,
                        year: classYear,
                        semester: modalEl.querySelector('#eduDegreeClassSemester').value,
                        classType: modalEl.querySelector('#eduDegreeClassType').value,
                        credits: credits,
                        weeklyHours: weeklyHours,
                        yearlyHours: yearlyHours,
                        color: modalEl.querySelector('#eduDegreeClassColor').value
                    };
                    if (editDisciplineId) {
                        var oldClassYear = Number(modalEl.querySelector('#eduDegreeEditDisciplineYear').value);
                        var oldClassRow = nextYears.filter(function (item) { return item.year === oldClassYear; })[0];
                        var oldClass = oldClassRow && oldClassRow.disciplines.filter(function (item) { return item.id === editDisciplineId; })[0];
                        if (!oldClass) { _toast('The class being edited no longer exists.', 'error'); return false; }
                        oldClassRow.disciplines = oldClassRow.disciplines.filter(function (item) { return item.id !== editDisciplineId; });
                        var movedSlots = oldClassRow.slots.filter(function (slot) { return slot.disciplineId === editDisciplineId; });
                        oldClassRow.slots = oldClassRow.slots.filter(function (slot) { return slot.disciplineId !== editDisciplineId; });
                        classRow.disciplines.push(classRecord);
                        var moveConflict = false;
                        movedSlots.forEach(function (slot) {
                            var start = Number(slot.start.slice(0, 2)) * 60 + Number(slot.start.slice(3, 5));
                            var conflict = classRow.slots.some(function (other) {
                                if (other.day !== slot.day) return false;
                                var otherClass = classRow.disciplines.filter(function (item) { return item.id === other.disciplineId; })[0];
                                if (!otherClass || (classRecord.semester !== 'full-year' && otherClass.semester !== 'full-year' && classRecord.semester !== otherClass.semester)) return false;
                                var otherStart = Number(other.start.slice(0, 2)) * 60 + Number(other.start.slice(3, 5));
                                return start < otherStart + other.duration * 60 && otherStart < start + slot.duration * 60;
                            });
                            if (conflict) { moveConflict = true; return; }
                            classRow.slots.push(slot);
                        });
                        if (moveConflict) {
                            _toast('Moving this class would create an overlapping timetable session.', 'error');
                            return false;
                        }
                    } else {
                        classRow.disciplines.push(classRecord);
                    }
                }
                var sessionClass = modalEl.querySelector('#eduDegreeSessionClass').value;
                var sessionStart = modalEl.querySelector('#eduDegreeSessionStart').value;
                var sessionDuration = Number(modalEl.querySelector('#eduDegreeSessionDuration').value);
                if (sessionClass && sessionStart) {
                    var sessionYear = Number(modalEl.querySelector('#eduDegreeSessionYear').value);
                    var sessionRow = nextYears.filter(function (item) { return item.year === sessionYear; })[0];
                    var sessionDiscipline = sessionRow && sessionRow.disciplines.filter(function (item) { return item.id === sessionClass; })[0];
                    var editSessionId = modalEl.querySelector('#eduDegreeEditSessionId').value;
                    if (!sessionDiscipline || !Number.isFinite(sessionDuration) || sessionDuration < 0.5 ||
                        sessionDuration > 12 || sessionDuration * 2 !== Math.round(sessionDuration * 2) ||
                        !/^([01]\d|2[0-3]):[0-5]\d$/.test(sessionStart)) {
                        _toast('Check the timetable session details.', 'error');
                        return false;
                    }
                    var startMinutes = Number(sessionStart.slice(0, 2)) * 60 + Number(sessionStart.slice(3, 5));
                    if (startMinutes < 420 || startMinutes >= 1380 || startMinutes % 30 !== 0 ||
                        startMinutes + sessionDuration * 60 > 1380) {
                        _toast('Sessions must fit the 07:00–23:00 timetable grid in 30-minute increments.', 'error');
                        return false;
                    }
                    var overlap = sessionRow.slots.some(function (slot) {
                        if (editSessionId && slot.id === editSessionId) return false;
                        var otherDiscipline = sessionRow.disciplines.filter(function (item) { return item.id === slot.disciplineId; })[0];
                        if (!otherDiscipline || slot.day !== Number(modalEl.querySelector('#eduDegreeSessionDay').value)) return false;
                        if (sessionDiscipline.semester !== 'full-year' && otherDiscipline.semester !== 'full-year' &&
                            sessionDiscipline.semester !== otherDiscipline.semester) return false;
                        var otherStart = Number(slot.start.slice(0, 2)) * 60 + Number(slot.start.slice(3, 5));
                        return startMinutes < otherStart + slot.duration * 60 &&
                            otherStart < startMinutes + sessionDuration * 60;
                    });
                    if (overlap) { _toast('This session overlaps another class in the same semester.', 'error'); return false; }
                    var sessionRecord = {
                        id: editSessionId || _id('eduslot'),
                        disciplineId: sessionClass,
                        day: Number(modalEl.querySelector('#eduDegreeSessionDay').value),
                        start: sessionStart,
                        duration: sessionDuration
                    };
                    if (editSessionId) {
                        var oldSessionYear = nextYears.filter(function (item) {
                            return item.slots.some(function (slot) { return slot.id === editSessionId; });
                        })[0];
                        if (oldSessionYear && oldSessionYear.year !== sessionYear) {
                            oldSessionYear.slots = oldSessionYear.slots.filter(function (slot) { return slot.id !== editSessionId; });
                        }
                        sessionRow.slots = sessionRow.slots.filter(function (slot) { return slot.id !== editSessionId; });
                    }
                    sessionRow.slots.push(sessionRecord);
                }
                var result;
                try {
                    result = updateDegree(institutionId, degree.id, {
                    name: modalEl.querySelector('#eduDegreeEditName').value,
                    qualificationLevel: modalEl.querySelector('#eduDegreeEditLevel').value,
                    qualificationTitle: modalEl.querySelector('#eduDegreeEditAward').value,
                    awards: _parseAwardLines(modalEl.querySelector('#eduDegreeEditAwards').value, Number(modalEl.querySelector('#eduDegreeEditDuration').value), modalEl.querySelector('#eduDegreeEditLevel').value, modalEl.querySelector('#eduDegreeEditAward').value),
                    durationYears: Number(modalEl.querySelector('#eduDegreeEditDuration').value),
                    academicWeeksPerYear: modalEl.querySelector('#eduDegreeEditWeeks').value || null,
                    years: nextYears
                    });
                } catch (validationError) {
                    _toast(validationError.message, 'error');
                    return false;
                }
                if (!result.success) { _toast(result.reason, 'error'); return false; }
                _toast('Degree programme updated.', 'success');
                if (typeof onSuccess === 'function') onSuccess();
                return true;
            }
        });
    }

    window.EducationDegrees = {
        getDegrees: getDegrees,
        createDegree: createDegree,
        addDiscipline: addDiscipline,
        addSession: addSession,
        removeSession: removeSession,
        updateDegree: updateDegree,
        deleteDegree: deleteDegree,
        importTimetable: importTimetable,
        openManager: openManager
    };
    window.openEducationDegreeManager = openManager;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = window.EducationDegrees;
    }
})();