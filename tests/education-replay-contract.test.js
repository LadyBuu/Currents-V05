// Contract for annual Education replay, written before the implementation.
// Section "Replay planner contract" of
// docs/annual-01-education-progression-replay-design.md defines the API.
//
// The first group pins today's behaviour that the design has to work around.
// The second runs as soon as js/education/education-replay.js exists.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const file = (name) => path.join(__dirname, '..', 'js', name);

function load(name, window = {}) {
    vm.runInNewContext(fs.readFileSync(file(name), 'utf8'), { window, console });
    return window;
}
const plain = (value) => JSON.parse(JSON.stringify(value));

test('today: a capped gain cannot be replayed from the gain actually applied', () => {
    const window = load('education/education-constants.js');
    const rules = load('education/education-rules.js', window).EducationRules;
    assert.equal(rules.calculateLearningResult(95, 10).increased, 5);
    // After an earlier correction the same request must be worth more again.
    assert.equal(rules.calculateLearningResult(70, 5).newLevel, 75);
    assert.equal(rules.calculateLearningResult(70, 10).newLevel, 80);
});

test('today: role skill only ever rises, so one year cannot be subtracted from it', () => {
    const source = fs.readFileSync(file('roles/role-commands.js'), 'utf8');
    const body = source.slice(source.indexOf('function recordCharacterSkillProgress('));
    assert.match(body.slice(0, 1500), /if \(skillLevel <= currentSkill\)/);
});

test('today: a subject with no record reads the same as a recorded zero', () => {
    const source = fs.readFileSync(file('education/education-learning.js'), 'utf8');
    assert.match(source, /return record \? \(record\.level \|\| 0\) : 0;/);
});

const replayFile = file('education/education-replay.js');
const skip = fs.existsSync(replayFile) ? false : 'education-replay.js is not built yet';
const replay = () => load('education/education-replay.js').EducationReplay;

const annual = (year, requested, extra = {}) => ({
    type: 'annual', year, sourceKey: `edu-annual:v1:school:ada:${year}`,
    gains: [{ key: 'maths', requested }], ...extra
});
const chain = (events, baseline = { maths: 0 }) => ({ baseline, events });

test('source keys are stable and cannot collide through separators', { skip }, () => {
    const R = replay();
    assert.equal(R.sourceKey('school', 'ada', 1900), 'edu-annual:v1:school:ada:1900');
    assert.notEqual(R.sourceKey('a:b', 'c', 1900), R.sourceKey('a', 'b:c', 1900));
    assert.notEqual(R.sourceKey('school', 'ada', -1), R.sourceKey('school', 'ada', 1));
});

test('rebuilding twice gives the same result and changes no input', { skip }, () => {
    const R = replay();
    const input = chain([annual(1901, 10), annual(1900, 10)]);
    const before = plain(input);
    const first = plain(R.rebuild(input));
    assert.deepEqual(plain(R.rebuild(input)), first);
    assert.deepEqual(plain(input), before);
    assert.equal(first.levels.maths, 20);
});

test('correcting a year replaces its source and recomputes later years', { skip }, () => {
    const R = replay();
    const events = [annual(1900, 60), annual(1901, 30), annual(1902, 30)];
    assert.equal(R.rebuild(chain(events)).levels.maths, 100);
    const corrected = R.replaceSource(events, events[0].sourceKey, annual(1900, 20));
    assert.equal(corrected.length, 3);
    const result = R.rebuild(chain(corrected));
    assert.equal(result.levels.maths, 80);
    assert.deepEqual(plain(result.effects.map((e) => [e.before, e.after])), [[0, 20], [20, 50], [50, 80]]);
});

test('removing a year keeps manual changes made around it', { skip }, () => {
    const R = replay();
    const events = [annual(1900, 10), { type: 'set', year: 1901, key: 'maths', level: 40 }, annual(1902, 10)];
    const result = R.rebuild(chain(R.replaceSource(events, events[0].sourceKey, null)));
    assert.equal(result.levels.maths, 50);
});

test('a missing record is not a zero, and a genuine zero is kept', { skip }, () => {
    const R = replay();
    const absent = R.rebuild(chain([annual(1900, 10)], {}));
    assert.equal(absent.effects[0].existedBefore, false);
    assert.deepEqual(plain(R.rebuild(chain([], {})).levels), {});
    assert.deepEqual(plain(R.rebuild(chain([], { maths: 0 })).levels), { maths: 0 });
    // null means "there was a level, and nobody recorded what it was".
    const unknown = R.rebuild(chain([annual(1900, 10)], { maths: null }));
    assert.equal(unknown.known, false);
    assert.equal(unknown.reason, 'unknown_baseline');
});

test('legacy years without source keys refuse the whole replay', { skip }, () => {
    const R = replay();
    const legacy = { type: 'annual', year: 1900, gains: [{ key: 'maths', gain: 5 }] };
    const result = R.rebuild(chain([legacy, annual(1901, 5)]));
    assert.equal(result.known, false);
    assert.equal(result.reason, 'missing_provenance');
    assert.equal(result.levels, undefined);
});

test('two schools in one year replay in their recorded order', { skip }, () => {
    const R = replay();
    const second = annual(1900, 30, { sequence: 2, sourceKey: 'edu-annual:v1:college:ada:1900' });
    const result = R.rebuild(chain([second, annual(1900, 80, { sequence: 1 })]));
    assert.deepEqual(plain(result.effects.map((e) => [e.before, e.after])), [[0, 80], [80, 100]]);
});
