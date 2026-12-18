// bin/scoring-decide.mjs (the pure stop decision) and bin/scoring-next.mjs (the script that reads the scores file and the
// settings, and prints one decision line): the stops of the refining-plans loop, ported from the stack's scorecard-next.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { decide } from '../bin/scoring-decide.mjs';
import { KIT_FILE, REAL_KIT, makeRepo, runNode, writeFiles } from './support.mjs';

const ROUNDS_MODE = { passScore: 90, scoringRounds: 3, scoringEnd: 'rounds', scoringStall: 3, autoRun: false };
const LEVEL_MODE = { ...ROUNDS_MODE, scoringEnd: 'level' };
const PLENTY = { ceiling: 100, closable: 40 };

// One graded round of a scores file: its number, its total and how many findings of each severity it holds.
function round(number, total, { blockers = 0, materials = 0, minors = 0 } = {})
{
    const findings = [
        ...Array.from({ length: blockers }, (_, index) => ({ text: `blocker ${index}`, severity: 'BLOCKER' })),
        ...Array.from({ length: materials }, (_, index) => ({ text: `material ${index}`, severity: 'MATERIAL' })),
        ...Array.from({ length: minors }, (_, index) => ({ text: `minor ${index}`, severity: 'MINOR' })),
    ];
    return { round: number, at: '2026-01-01T00:00:00Z', total, criteria: { C1: total }, findings };
}
const series = (...totals) => totals.map((total, index) => round(index, total));
const lineOf = (rounds, extra = {}, settings = ROUNDS_MODE) => decide({ rounds, settings, ...PLENTY, ...extra }).line;

// --- decide: rounds mode ---

test('rounds mode: the pass score with nothing open is a pass, with the rounds used', () =>
{
    assert.equal(lineOf([round(0, 92)]), 'pass - rounds 1/3');
    assert.equal(lineOf([round(0, 90, { minors: 2 })]), 'pass - rounds 1/3');
});

test('rounds mode: the pass score with a MATERIAL open is a pass with fixes', () =>
{
    assert.equal(lineOf([round(0, 92, { materials: 1 })]), 'pass-with-fixes - rounds 1/3');
});

test('rounds mode: a BLOCKER open is no pass, even at the pass score', () =>
{
    assert.equal(lineOf([round(0, 92, { blockers: 1 })]), 'revise - rounds 1/3');
});

test('rounds mode: a draft under the pass score with room left is revised', () =>
{
    assert.equal(lineOf([round(0, 60)]), 'revise - rounds 1/3');
    assert.equal(lineOf(series(60, 75)), 'revise - rounds 2/3');
});

test('rounds mode: the rounds cap stops the loop, with the ask where auto-run is off', () =>
{
    assert.equal(lineOf(series(60, 75, 88)), 'stopped rounds ask - rounds 3/3');
});

test('rounds mode: a round that rose by under 5 stops the loop; 5 exactly does not', () =>
{
    assert.equal(lineOf(series(60, 64)), 'stopped rose-under-5 ask - rounds 2/3');
    assert.equal(lineOf(series(60, 65)), 'revise - rounds 2/3');
    assert.equal(lineOf(series(60, 55)), 'stopped rose-under-5 ask - rounds 2/3');
});

test("rounds mode: the first round of the run is never stopped for its rise", () =>
{
    assert.equal(lineOf([round(0, 10)]), 'revise - rounds 1/3');
});

test('rounds mode: closable is measured over the capped total, so a BLOCKER-capped round 0 with room above it is revised', () =>
{
    const capped = [round(0, 60, { blockers: 1 })];
    assert.equal(lineOf(capped, { ceiling: 91, closable: 31 }), 'revise - rounds 1/3');
    assert.equal(lineOf(capped, { ceiling: 91, closable: 3 }), 'stopped closable ask - rounds 1/3');
});

test('rounds mode: a ceiling under the pass score stops the loop', () =>
{
    assert.equal(lineOf([round(0, 60)], { ceiling: 89 }), 'stopped ceiling ask - rounds 1/3');
    assert.equal(lineOf([round(0, 60)], { ceiling: 90 }), 'revise - rounds 1/3');
});

test('rounds mode: under 5 points closable stops the loop; 5 does not', () =>
{
    assert.equal(lineOf([round(0, 60)], { closable: 4 }), 'stopped closable ask - rounds 1/3');
    assert.equal(lineOf([round(0, 60)], { closable: 5 }), 'revise - rounds 1/3');
});

test("rounds mode: the stops come in the stack's order - rounds, rose, ceiling, closable", () =>
{
    const everything = { ceiling: 10, closable: 0 };
    assert.equal(lineOf(series(60, 61, 62), everything), 'stopped rounds ask - rounds 3/3');
    assert.equal(lineOf(series(60, 61), everything), 'stopped rose-under-5 ask - rounds 2/3');
    assert.equal(lineOf([round(0, 60)], everything), 'stopped ceiling ask - rounds 1/3');
    assert.equal(lineOf([round(0, 60)], { ceiling: 95, closable: 0 }), 'stopped closable ask - rounds 1/3');
});

test("rounds mode: a pass or a pass with fixes ends the loop before any stop, on the last round of the cap too", () =>
{
    assert.equal(lineOf(series(60, 75, 91), { ceiling: 0, closable: 0 }), 'pass - rounds 3/3');
    assert.equal(lineOf([...series(60, 75), round(2, 91, { materials: 1 })], { ceiling: 0, closable: 0 }), 'pass-with-fixes - rounds 3/3');
});

test("rounds mode: a caller's round limit holds when it is the smaller; scoringRounds holds when it is", () =>
{
    assert.equal(lineOf(series(60, 75), { roundLimit: 2 }), 'stopped rounds ask - rounds 2/2');
    assert.equal(lineOf(series(60, 75, 88), { roundLimit: 5 }), 'stopped rounds ask - rounds 3/3');
});

test("rounds mode: the rounds the user's 'one more round' bought raise the cap", () =>
{
    assert.equal(lineOf(series(60, 75, 88), { bought: 1 }), 'revise - rounds 3/4');
    assert.equal(lineOf(series(60, 70, 80, 89), { bought: 1 }), 'stopped rounds ask - rounds 4/4');
    assert.equal(lineOf(series(60, 75), { roundLimit: 2, bought: 1 }), 'revise - rounds 2/3');
});

test('rounds mode: scoringRounds of 1 stops after the first graded round', () =>
{
    assert.equal(lineOf([round(0, 60)], {}, { ...ROUNDS_MODE, scoringRounds: 1 }), 'stopped rounds ask - rounds 1/1');
});

// --- decide: the action of a stop, in both modes ---

test('a stop with auto-run on approves marked when the best round holds no BLOCKER', () =>
{
    const on = { ...ROUNDS_MODE, autoRun: true };
    assert.equal(lineOf([round(0, 60, { blockers: 1 }), round(1, 63)], {}, on), 'stopped rose-under-5 approve-marked - rounds 2/3');
});

test('a stop with auto-run on hands the BLOCKER to the rule when the best round holds one', () =>
{
    const on = { ...ROUNDS_MODE, autoRun: true };
    assert.equal(lineOf([round(0, 60, { blockers: 1 }), round(1, 63, { blockers: 1 })], {}, on), 'stopped rose-under-5 rule-blocker - rounds 2/3');
});

test('the best round is the highest total, and the newest one on a tie', () =>
{
    const on = { ...ROUNDS_MODE, autoRun: true };
    assert.equal(lineOf([round(0, 70), round(1, 70, { blockers: 1 })], {}, on), 'stopped rose-under-5 rule-blocker - rounds 2/3');
    assert.equal(lineOf([round(0, 70, { blockers: 1 }), round(1, 70)], {}, on), 'stopped rose-under-5 approve-marked - rounds 2/3');
    assert.equal(lineOf([round(0, 80, { blockers: 1 }), round(1, 70)], {}, on), 'stopped rose-under-5 rule-blocker - rounds 2/3');
});

test('auto-run off asks whatever the best round holds', () =>
{
    assert.equal(lineOf([round(0, 70, { blockers: 1 }), round(1, 70, { blockers: 1 })]), 'stopped rose-under-5 ask - rounds 2/3');
});

// --- decide: level mode ---

test('level mode: the pass score with nothing open is a pass, with the stall count', () =>
{
    assert.equal(lineOf([round(0, 92)], {}, LEVEL_MODE), 'pass - stall 0/3');
});

test('level mode: a pass with fixes does not end the loop - the draft is revised and graded again', () =>
{
    assert.equal(lineOf([round(0, 92, { materials: 1 })], {}, LEVEL_MODE), 'revise - stall 0/3');
});

test('level mode: a draft with progress is revised, whatever the ceiling, the closable points or the rounds', () =>
{
    const nothing = { ceiling: 10, closable: 0 };
    const withMaterial = (...totals) => totals.map((total, index) => round(index, total, { materials: 1 }));
    assert.equal(lineOf(withMaterial(60, 61, 63, 66, 70, 75), nothing, LEVEL_MODE), 'revise - stall 0/3');
    assert.equal(lineOf(withMaterial(60, 62), { ...nothing, roundLimit: 1, bought: 0 }, LEVEL_MODE), 'revise - stall 0/3');
});

test("level mode: 86, 84, 86 after a best of 86 is three rounds with no progress, and the stall stops the loop", () =>
{
    assert.equal(lineOf(series(60, 86, 86, 84, 86), {}, LEVEL_MODE), 'stopped stall ask - stall 3/3');
    assert.equal(lineOf(series(60, 86, 86, 84), {}, LEVEL_MODE), 'revise - stall 2/3');
});

test('level mode: a total 1 point over the best so far is progress; equal is not', () =>
{
    assert.equal(lineOf(series(60, 86, 87), {}, LEVEL_MODE), 'revise - stall 0/3');
    assert.equal(lineOf(series(60, 86, 86), {}, LEVEL_MODE), 'revise - stall 1/3');
});

test('level mode: a rolled-back round (the best card again) is no progress', () =>
{
    assert.equal(lineOf([round(0, 60), round(1, 86), round(2, 86)], {}, LEVEL_MODE), 'revise - stall 1/3');
});

test('level mode: fewer open MATERIALs at a flat total is progress, so closing them never stalls the loop', () =>
{
    const closing = [3, 2, 1, 0].map((materials, index) => round(index, 86, { materials }));
    const flat = [3, 3, 3, 3].map((materials, index) => round(index, 86, { materials }));
    assert.equal(lineOf(closing, {}, LEVEL_MODE), 'revise - stall 0/3');
    assert.equal(lineOf(flat, {}, LEVEL_MODE), 'stopped stall ask - stall 3/3');
});

test('level mode: progress resets the count, and only the trailing rounds count', () =>
{
    assert.equal(lineOf(series(60, 70, 70, 80), {}, LEVEL_MODE), 'revise - stall 0/3');
    assert.equal(lineOf(series(60, 70, 70, 70), {}, LEVEL_MODE), 'revise - stall 2/3');
});

test('level mode: scoringStall is the number of graded rounds in a row with no progress', () =>
{
    assert.equal(lineOf(series(60, 60), {}, { ...LEVEL_MODE, scoringStall: 1 }), 'stopped stall ask - stall 1/1');
    assert.equal(lineOf(series(60, 70, 70, 70, 70), {}, { ...LEVEL_MODE, scoringStall: 4 }), 'revise - stall 3/4');
    assert.equal(lineOf(series(60, 70, 70, 70, 70, 70), {}, { ...LEVEL_MODE, scoringStall: 4 }), 'stopped stall ask - stall 4/4');
});

test('level mode: the first round of the run is never a stall', () =>
{
    assert.equal(lineOf([round(0, 10)], {}, { ...LEVEL_MODE, scoringStall: 1 }), 'revise - stall 0/1');
});

test('level mode: a stop takes the same action as in rounds mode', () =>
{
    const stalled = { ...LEVEL_MODE, scoringStall: 2 };
    const clean = [round(0, 60), round(1, 80), round(2, 80), round(3, 80)];
    const blocked = [round(0, 60), round(1, 80, { blockers: 1 }), round(2, 80, { blockers: 1 }), round(3, 79, { blockers: 1 })];
    assert.equal(lineOf(clean, {}, stalled), 'stopped stall ask - stall 2/2');
    assert.equal(lineOf(clean, {}, { ...stalled, autoRun: true }), 'stopped stall approve-marked - stall 2/2');
    assert.equal(lineOf(blocked, {}, { ...stalled, autoRun: true }), 'stopped stall rule-blocker - stall 2/2');
});

test('level mode: a caller round limit and bought rounds are ignored', () =>
{
    assert.equal(lineOf(series(60, 70, 80), { roundLimit: 1, bought: 0 }, LEVEL_MODE), 'revise - stall 0/3');
});

// The progress rule: fewer open BLOCKERs or MATERIALs, or a new best while the best is under the pass score.

const STALL_TWO = { ...LEVEL_MODE, scoringStall: 2 };
const withOpen = (open, ...totals) => totals.map((total, index) => round(index, total, open));

test('level mode: a score that creeps up at or over the pass score with a MATERIAL open is a stall', () =>
{
    assert.equal(lineOf(withOpen({ materials: 1 }, 92, 93, 94), {}, STALL_TWO), 'stopped stall ask - stall 2/2');
    assert.equal(lineOf(withOpen({ materials: 1 }, 90, 91), {}, STALL_TWO), 'revise - stall 1/2');
});

test('level mode: a rise past the pass score with a MATERIAL open is progress the first time only', () =>
{
    assert.equal(lineOf(withOpen({ materials: 1 }, 86, 92), {}, LEVEL_MODE), 'revise - stall 0/3');
    assert.equal(lineOf(withOpen({ materials: 1 }, 86, 92, 94), {}, LEVEL_MODE), 'revise - stall 1/3');
});

test('level mode: fewer open MATERIALs at a flat total over the pass score is progress', () =>
{
    assert.equal(lineOf([round(0, 92, { materials: 2 }), round(1, 92, { materials: 1 })], {}, LEVEL_MODE), 'revise - stall 0/3');
});

test('level mode: fewer open BLOCKERs at a flat total is progress, even where a MATERIAL opens', () =>
{
    assert.equal(lineOf([round(0, 70, { blockers: 1 }), round(1, 70, { materials: 1 })], {}, LEVEL_MODE), 'revise - stall 0/3');
});

test('level mode: fewer open BLOCKERs than the fewest of all earlier rounds is progress, not fewer than the round before', () =>
{
    const rounds = [round(0, 70, { blockers: 1 }), round(1, 70, { blockers: 2 }), round(2, 70, { blockers: 1 })];
    assert.equal(lineOf(rounds, {}, STALL_TWO), 'stopped stall ask - stall 2/2');
});

test('level mode: a draft with nothing open, under the pass score and a ceiling under it too, stalls whatever it scores', () =>
{
    assert.equal(lineOf(series(80, 81, 82), { ceiling: 85 }, STALL_TWO), 'stopped stall ask - stall 2/2');
});

test('level mode: the same draft with a ceiling at the pass score or more is still revised', () =>
{
    assert.equal(lineOf(series(80, 81, 82), { ceiling: 95 }, STALL_TWO), 'revise - stall 0/2');
    assert.equal(lineOf(series(80, 81, 82), { ceiling: 90 }, STALL_TWO), 'revise - stall 0/2');
});

test('level mode: with no ceiling given the low-ceiling rule does not apply', () =>
{
    assert.equal(decide({ rounds: series(80, 81, 82), settings: STALL_TWO }).line, 'revise - stall 0/2');
});

test('level mode: an older clean round is judged by the ceiling only while the newest round is in the same state', () =>
{
    const newestOpen = [round(0, 80), round(1, 81), round(2, 81, { materials: 1 })];
    assert.equal(lineOf(newestOpen, { ceiling: 85 }, STALL_TWO), 'revise - stall 1/2');
});

test('level mode: a low ceiling does not stall a round that still has a MATERIAL open', () =>
{
    const stillOpen = [round(0, 80, { materials: 1 }), round(1, 82, { materials: 1 })];
    assert.equal(lineOf(stillOpen, { ceiling: 85 }, LEVEL_MODE), 'revise - stall 0/3');
});

test('level mode: closing the last MATERIAL does not lift the low-ceiling rule', () =>
{
    const closed = [round(0, 80, { materials: 1 }), round(1, 82)];
    assert.equal(lineOf(closed, { ceiling: 85 }, LEVEL_MODE), 'revise - stall 1/3');
});

test('level mode: a low ceiling does not stall a round that still has a BLOCKER open', () =>
{
    const blocked = [round(0, 60, { blockers: 1 }), round(1, 61, { blockers: 1 })];
    assert.equal(lineOf(blocked, { ceiling: 85 }, STALL_TWO), 'revise - stall 0/2');
});

// --- the script ---

const SCORES = '.alfred-mods/scores/plan.json';
const KIT_SCRIPTS = ['scoring-next.mjs', 'scoring-decide.mjs', 'kit-settings.mjs', 'constants.mjs'];

function scoresFile(rounds, extra = {}) {
    return { version: 1, slug: 'plan', subject: { kind: 'plan', ref: 'plan' }, updatedAt: '2026-01-01T00:00:00Z', scale: 100, rounds, ...extra };
}

// A throwaway git repo with the kit's scripts in .claude/kit, a kit settings file and a scores file.
function makeScoringRepo(t, { settings = {}, rounds = series(60), files = {} } = {})
{
    const repo = makeRepo(t, { [KIT_FILE]: settings, [SCORES]: scoresFile(rounds), ...files });
    fs.mkdirSync(path.join(repo, '.claude/kit'), { recursive: true });
    for (const script of KIT_SCRIPTS) fs.copyFileSync(path.join(REAL_KIT, 'bin', script), path.join(repo, '.claude/kit', script));
    return repo;
}

function run(repo, args, { cwd = repo } = {})
{
    return runNode(path.join(repo, '.claude/kit/scoring-next.mjs'), args, { cwd, env: { PATH: process.env.PATH } });
}

const treeOf = (repo) => fs.readdirSync(repo, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.parentPath.includes(`${path.sep}.git`))
    .map((entry) => `${path.join(entry.parentPath, entry.name)}:${fs.statSync(path.join(entry.parentPath, entry.name)).mtimeMs}`).sort();

test('the script prints one decision line for a draft that needs a revision, and exits 0', (t) =>
{
    const repo = makeScoringRepo(t);

    const result = run(repo, [SCORES, '--ceiling', '95', '--closable', '10']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'revise - rounds 1/3\n');
    assert.equal(result.stderr, '');
});

test('the script revises a BLOCKER-capped round 0 whose closable points are counted over the capped total', (t) =>
{
    const repo = makeScoringRepo(t, { rounds: [round(0, 60, { blockers: 1 })] });

    assert.equal(run(repo, [SCORES, '--ceiling', '91', '--closable', '31']).stdout, 'revise - rounds 1/3\n');
    assert.equal(run(repo, [SCORES, '--ceiling', '91', '--closable', '3']).stdout, 'stopped closable ask - rounds 1/3\n');
});

test('the script reads the pass score, the end and the counts from the kit settings file', (t) =>
{
    const repo = makeScoringRepo(t, { settings: { passScore: 60, scoringRounds: 5 }, rounds: [round(0, 62)] });

    const result = run(repo, [SCORES, '--ceiling', '95', '--closable', '10']);

    assert.equal(result.stdout, 'pass - rounds 1/5\n');
});

test('the script reads the old setting names too', (t) =>
{
    const repo = makeScoringRepo(t, { settings: { pass_score: 60, auto_run: 'on' }, rounds: [round(0, 55), round(1, 58)] });

    const result = run(repo, [SCORES, '--ceiling', '95', '--closable', '10']);

    assert.equal(result.stdout, 'stopped rose-under-5 approve-marked - rounds 2/3\n');
});

test('the script in level mode prints the stall count and needs no ceiling or closable', (t) =>
{
    const repo = makeScoringRepo(t, { settings: { scoringEnd: 'level', scoringStall: 2 }, rounds: series(60, 86, 86, 84) });

    const result = run(repo, [SCORES]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'stopped stall ask - stall 2/2\n');
});

test('the script in level mode takes --ceiling: a clean draft under the pass score with a ceiling under it stalls', (t) =>
{
    const repo = makeScoringRepo(t, { settings: { scoringEnd: 'level', scoringStall: 2 }, rounds: series(80, 81, 82) });

    assert.equal(run(repo, [SCORES, '--ceiling', '85']).stdout, 'stopped stall ask - stall 2/2\n');
    assert.equal(run(repo, [SCORES, '--ceiling', '95']).stdout, 'revise - stall 0/2\n');
    assert.equal(run(repo, [SCORES]).stdout, 'revise - stall 0/2\n');
});

test('auto-run in the kit settings file turns the ask into the marked approval', (t) =>
{
    const repo = makeScoringRepo(t, { settings: { autoRun: 'on' }, rounds: series(60, 62) });

    const result = run(repo, [SCORES, '--ceiling', '95', '--closable', '10']);

    assert.equal(result.stdout, 'stopped rose-under-5 approve-marked - rounds 2/3\n');
});

test('--first counts only the rounds of this run, and the first of them is never stopped for its rise', (t) =>
{
    const repo = makeScoringRepo(t, { rounds: [round(0, 40), round(1, 95), round(2, 95), round(3, 60)] });

    const withFirst = run(repo, [SCORES, '--ceiling', '95', '--closable', '10', '--first', '3']);
    const without = run(repo, [SCORES, '--ceiling', '95', '--closable', '10']);

    assert.equal(withFirst.stdout, 'revise - rounds 1/3\n');
    assert.equal(without.stdout, 'stopped rounds ask - rounds 4/3\n');
});

test('--round-limit and --bought change the cap in rounds mode', (t) =>
{
    const repo = makeScoringRepo(t, { rounds: series(60, 75) });

    assert.equal(run(repo, [SCORES, '--ceiling', '95', '--closable', '10', '--round-limit', '2']).stdout, 'stopped rounds ask - rounds 2/2\n');
    assert.equal(run(repo, [SCORES, '--ceiling', '95', '--closable', '10', '--round-limit', '2', '--bought', '1']).stdout, 'revise - rounds 2/3\n');
});

test('--round-limit and --bought are ignored in level mode', (t) =>
{
    const repo = makeScoringRepo(t, { settings: { scoringEnd: 'level' }, rounds: series(60, 75) });

    assert.equal(run(repo, [SCORES, '--round-limit', '1']).stdout, 'revise - stall 0/3\n');
});

test('the script finds the project root from a folder below it', (t) =>
{
    const repo = makeScoringRepo(t, { files: { 'docs/deep/keep.txt': 'x' } });

    const result = run(repo, [path.join(repo, SCORES), '--ceiling', '95', '--closable', '10'], { cwd: path.join(repo, 'docs/deep') });

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'revise - rounds 1/3\n');
});

test('the script writes nothing: the tree and the scores file stay as they were', (t) =>
{
    const repo = makeScoringRepo(t, { rounds: series(60, 75) });
    const before = treeOf(repo);
    const bytes = fs.readFileSync(path.join(repo, SCORES), 'utf8');

    run(repo, [SCORES, '--ceiling', '95', '--closable', '10']);

    assert.deepEqual(treeOf(repo), before);
    assert.equal(fs.readFileSync(path.join(repo, SCORES), 'utf8'), bytes);
});

for (const [label, argument, files] of [
    ['a file outside the scores folder', 'docs/plan.json', { 'docs/plan.json': scoresFile(series(60)) }],
    ['a file in another folder under .alfred-mods', '.alfred-mods/plan.json', { '.alfred-mods/plan.json': scoresFile(series(60)) }],
    ['a path with a .. segment', '.alfred-mods/scores/../../docs/plan.json', { 'docs/plan.json': scoresFile(series(60)) }],
    ['a file that is not .json', '.alfred-mods/scores/plan.txt', { '.alfred-mods/scores/plan.txt': '{}' }],
    ['a file that does not exist', '.alfred-mods/scores/missing.json', {}],
    ['the scores folder itself', '.alfred-mods/scores', {}],
])
{
    test(`${label} exits 1 with the reason on stderr and prints no decision`, (t) =>
    {
        const repo = makeScoringRepo(t, { files });

        const result = run(repo, [argument, '--ceiling', '95', '--closable', '10']);

        assert.equal(result.status, 1);
        assert.equal(result.stdout, '');
        assert.match(result.stderr, /^scoring-next: \S/);
    });
}

test('a link in the scores folder that points outside it is refused', (t) =>
{
    const repo = makeScoringRepo(t, { files: { 'docs/plan.json': scoresFile(series(60)) } });
    fs.symlinkSync(path.join(repo, 'docs/plan.json'), path.join(repo, '.alfred-mods/scores/link.json'));

    const result = run(repo, ['.alfred-mods/scores/link.json', '--ceiling', '95', '--closable', '10']);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /outside \.alfred-mods\/scores/);
});

for (const [label, content] of [
    ['not JSON', '{ not json'],
    ['a JSON array', '[1]'],
    ['a file with no rounds', JSON.stringify({ version: 1, rounds: [] })],
    ['rounds that are not a list', JSON.stringify({ version: 1, rounds: 'many' })],
    ['a round with no total', JSON.stringify({ rounds: [{ round: 0, findings: [] }] })],
    ['a round whose total is not a number', JSON.stringify({ rounds: [{ round: 0, total: 'high', findings: [] }] })],
    ['a round with no findings list', JSON.stringify({ rounds: [{ round: 0, total: 60 }] })],
    ['a finding with no severity', JSON.stringify({ rounds: [{ round: 0, total: 60, findings: [{ text: 'x' }] }] })],
    ['a round with no number', JSON.stringify({ rounds: [{ total: 60, findings: [] }] })],
])
{
    test(`a scores file that is ${label} exits 1 and says so`, (t) =>
    {
        const repo = makeScoringRepo(t);
        fs.writeFileSync(path.join(repo, SCORES), content);

        const result = run(repo, [SCORES, '--ceiling', '95', '--closable', '10']);

        assert.equal(result.status, 1);
        assert.equal(result.stdout, '');
        assert.match(result.stderr, /^scoring-next: .*plan\.json/);
    });
}

for (const [label, args] of [
    ['no scores file', ['--ceiling', '95', '--closable', '10']],
    ['no --ceiling in rounds mode', [SCORES, '--closable', '10']],
    ['no --closable in rounds mode', [SCORES, '--ceiling', '95']],
    ['a --ceiling that is not a number', [SCORES, '--ceiling', 'high', '--closable', '10']],
    ['a negative --closable', [SCORES, '--ceiling', '95', '--closable', '-1']],
    ['a --first that is not a whole number', [SCORES, '--ceiling', '95', '--closable', '10', '--first', 'one']],
    ['a --first past the last round', [SCORES, '--ceiling', '95', '--closable', '10', '--first', '9']],
    ['a --round-limit of 0', [SCORES, '--ceiling', '95', '--closable', '10', '--round-limit', '0']],
    ['a --bought that is not a number', [SCORES, '--ceiling', '95', '--closable', '10', '--bought', 'x']],
    ['an unknown flag', [SCORES, '--ceiling', '95', '--closable', '10', '--force']],
    ['a flag with no value', [SCORES, '--ceiling', '95', '--closable']],
    ['two scores files', [SCORES, SCORES, '--ceiling', '95', '--closable', '10']],
])
{
    test(`${label} exits 1 with the reason on stderr`, (t) =>
    {
        const repo = makeScoringRepo(t);

        const result = run(repo, args);

        assert.equal(result.status, 1);
        assert.equal(result.stdout, '');
        assert.match(result.stderr, /^scoring-next: \S/);
    });
}

test('a missing ceiling is fine in level mode, and a bad one is still refused', (t) =>
{
    const repo = makeScoringRepo(t, { settings: { scoringEnd: 'level' } });

    assert.equal(run(repo, [SCORES]).status, 0);
    assert.equal(run(repo, [SCORES, '--ceiling', 'high']).status, 1);
});
