// bin/plan-time.mjs - the `## Time` section the solve-task skill describes, written from a plan file's steps.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { applyTimeSection, formatMinutes, renderTimeSection } from '../bin/plan-time.mjs';
import { REAL_KIT, makeRepo, makeTempDir, runNode, writeFiles } from './support.mjs';

const SCRIPT = path.join(REAL_KIT, 'bin', 'plan-time.mjs');
const NOW = new Date('2026-12-11T14:22:00Z');
const at = (time) => `2026-12-11T${time}:00Z`;

const WORKED_EXAMPLE = [
    { id: 'T1', title: 'Add refresh endpoint', status: 'done', estimateMin: 15, startedAt: at('13:00'), doneAt: at('13:20') },
    { id: 'T2', title: 'Rotate tokens', status: 'done', estimateMin: 20, startedAt: at('13:20'), doneAt: at('13:45') },
    { id: 'T3', title: 'Update interceptor', status: 'in_progress', estimateMin: 15, startedAt: at('14:13') },
    { id: 'T4', title: 'E2E tests', status: 'pending', estimateMin: 10 },
];

// An old section as an earlier run left it, written at 14:00 and with no closing rule.
const OLD_AT = new Date('2026-12-11T14:00:00Z');
const OLD_SECTION = renderTimeSection({ steps: WORKED_EXAMPLE, now: OLD_AT }).replace(/\n---$/, '');

const render = (steps, extra = {}) => renderTimeSection({ steps, now: NOW, ...extra }).split('\n');

test('the skill\'s worked example: ratio x1.3, Left 10m and 13m, totals 1h, 54m and 23m, 2/4 done', () =>
{
    assert.deepEqual(render(WORKED_EXAMPLE), [
        '## Time',
        '',
        '| Step | Estimate | Spent (wall clock) | Left (wall clock) | State |',
        '|---|---|---|---|---|',
        '| T1 Add refresh endpoint | 15m | 20m | - | done |',
        '| T2 Rotate tokens | 20m | 25m | - | done |',
        '| T3 Update interceptor | 15m | 9m | ≈10m | in progress |',
        '| T4 E2E tests | 10m | - | ≈13m | pending |',
        '| Total | 1h | 54m | ≈23m | 2/4 done |',
        '',
        'Ratio ×1.3 from 2 done steps. Spent and Left are wall clock; the alfred-mods Plan tab shows working time. Updated 2026-12-11 14:22.',
        '',
        '---',
    ]);
});

test('a running step past its forecast reads over by, with no approximation, and adds 0 to the Total', () =>
{
    const steps = [
        { id: 'T1', title: 'One', status: 'in_progress', estimateMin: 10, startedAt: at('14:02') },
        { id: 'T2', title: 'Two', status: 'pending', estimateMin: 20 },
    ];
    const lines = render(steps);

    assert.ok(lines.includes('| T1 One | 10m | 20m | over by 10m | in progress |'));
    assert.ok(lines.includes('| T2 Two | 20m | - | ≈20m | pending |'));
    assert.ok(lines.includes('| Total | 30m | 20m | ≈20m | 0/2 done |'));
    assert.ok(lines.some((line) => line.startsWith('Ratio uncalibrated - estimates as written. ')));
});

test('a skipped step leaves the Estimate total and the done count, and has nothing left', () =>
{
    const steps = [
        { id: 'T1', title: 'One', status: 'done', estimateMin: 10, startedAt: at('14:00'), doneAt: at('14:10') },
        { id: 'T2', title: 'Dropped', status: 'skipped', estimateMin: 30 },
    ];
    const lines = render(steps);

    assert.ok(lines.includes('| T2 Dropped | 30m | - | - | skipped |'));
    assert.ok(lines.includes('| Total | 10m | 10m | - | 1/1 done |'));
});

test('minutes under a minute read <1m, and the rest round to the nearest minute', () =>
{
    assert.equal(formatMinutes(0), '<1m');
    assert.equal(formatMinutes(0.9), '<1m');
    assert.equal(formatMinutes(1), '1m');
    assert.equal(formatMinutes(44.6), '45m');
    assert.equal(formatMinutes(59.6), '1h');
    assert.equal(formatMinutes(65), '1h 5m');
    assert.equal(formatMinutes(120), '2h');

    const steps = [{ id: 'T1', title: 'Quick', status: 'done', estimateMin: 5, startedAt: '2026-12-11T14:00:00Z', doneAt: '2026-12-11T14:00:30Z' }];
    assert.ok(render(steps).includes('| T1 Quick | 5m | <1m | - | done |'));
});

test('the ratio is computed unrounded, and a waited step stays out of it', () =>
{
    const steps = [
        { id: 'T1', title: 'A', status: 'done', estimateMin: 10, startedAt: at('13:00'), doneAt: at('13:10') },
        { id: 'T2', title: 'B', status: 'done', estimateMin: 10, startedAt: at('13:10'), doneAt: at('13:50') },
        { id: 'T3', title: 'C', status: 'done', estimateMin: 10, startedAt: at('13:50'), doneAt: at('14:00') },
        { id: 'T4', title: 'D', status: 'pending', estimateMin: 10 },
    ];

    const calibrated = render(steps, { waited: new Set(['T2']) });
    assert.ok(calibrated.includes('| T2 B | 10m | 40m (waited) | - | done |'));
    assert.ok(calibrated.some((line) => line.startsWith('Ratio ×1.0 from 2 done steps.')));
    assert.ok(calibrated.includes('| T4 D | 10m | - | ≈10m | pending |'));

    assert.ok(render(steps).some((line) => line.startsWith('Ratio ×2.0 from 3 done steps.')));
});

test('one done step is not enough to calibrate', () =>
{
    const steps = [
        { id: 'T1', title: 'A', status: 'done', estimateMin: 10, startedAt: at('13:00'), doneAt: at('13:30') },
        { id: 'T2', title: 'B', status: 'pending', estimateMin: 10 },
    ];

    assert.ok(render(steps).includes('| T2 B | 10m | - | ≈10m | pending |'));
});

test('a re-run replaces the section, keeps the change lines and the waited marks, and adds the new change', () =>
{
    const first = applyTimeSection('# Plan\n\nIntro.\n\n## Task 1\n\nBody.\n', { steps: WORKED_EXAMPLE, now: NOW, waited: new Set(['T1']) });
    const withLine = first.replace('\n---\n', '\n- 2026-12-11 14:05 T4 re-estimated 15m → 10m: total 1h 5m → 1h\n\n---\n');
    assert.notEqual(withLine, first);

    const later = new Date('2026-12-11T14:30:00Z');
    const steps = WORKED_EXAMPLE.map((step) => (step.id === 'T4' ? { ...step, estimateMin: 25 } : step));
    const second = applyTimeSection(withLine, { steps, now: later, change: 'T4 re-estimated 10m → 25m' });

    assert.match(second, /\| T1 Add refresh endpoint \| 15m \| 20m \(waited\) \| - \| done \|/);
    assert.match(second, /Updated 2026-12-11 14:30\./);
    assert.match(second, /- 2026-12-11 14:05 T4 re-estimated 15m → 10m: total 1h 5m → 1h\n- 2026-12-11 14:30 T4 re-estimated 10m → 25m: total 1h → 1h 15m\n\n---\n/);
    assert.equal(second.match(/^## Time$/gm).length, 1);
    assert.ok(second.startsWith('# Plan\n\nIntro.\n\n## Time\n'));
    assert.ok(second.endsWith('\n---\n\n## Task 1\n\nBody.\n'));

    assert.equal(applyTimeSection(second, { steps, now: later }), applyTimeSection(second, { steps, now: later }));
});

test('a section with no closing rule is replaced up to the next heading', () =>
{
    const text = `# Plan\n\n${OLD_SECTION}\n\n## Task 1\n\nBody.\n`;
    const out = applyTimeSection(text, { steps: WORKED_EXAMPLE, now: NOW });

    assert.ok(!out.includes('14:00'));
    assert.match(out, /\n---\n\n## Task 1\n\nBody\.\n$/);
});

test('a document with --- and ### Task but no ## heading keeps its tasks, and the section goes before the first of them', () =>
{
    const text = '# Prompt plan\n\nThree steps.\n\n---\n\n### Task 1\n\nDo one.\n\n### Task 2\n\nDo two.\n';
    const out = applyTimeSection(text, { steps: WORKED_EXAMPLE, now: NOW });

    assert.ok(out.startsWith('# Prompt plan\n\nThree steps.\n\n## Time\n'));
    assert.ok(out.endsWith('\n---\n\n---\n\n### Task 1\n\nDo one.\n\n### Task 2\n\nDo two.\n'));
    assert.equal(out.replace(/\n## Time[\s\S]*?\n---\n\n---\n/, '\n---\n'), text);
});

test('a header block runs to the first ### heading when no ## or --- comes first', () =>
{
    const out = applyTimeSection('# T\n\nLine one.\nLine two.\n\n### Task 1\n\nBody.\n', { steps: WORKED_EXAMPLE, now: NOW });

    assert.ok(out.startsWith('# T\n\nLine one.\nLine two.\n\n## Time\n'));
    assert.ok(out.endsWith('\n---\n\n### Task 1\n\nBody.\n'));
});

test('a document with no title gets the section at the top, and a title alone gets it after the title', () =>
{
    const noTitle = applyTimeSection('Just text.\n', { steps: WORKED_EXAMPLE, now: NOW });
    assert.ok(noTitle.startsWith('## Time\n'));
    assert.ok(noTitle.endsWith('\n---\n\nJust text.\n'));

    const onlyTitle = applyTimeSection('# Ledger\n', { steps: WORKED_EXAMPLE, now: NOW });
    assert.ok(onlyTitle.startsWith('# Ledger\n\n## Time\n'));
    assert.ok(onlyTitle.endsWith('\n---\n'));
});

test('the command creates a document that does not exist, and a second run with --change reads the first table', (t) =>
{
    const dir = makeTempDir(t, 'plan-time');
    writeFiles(dir, { 'plan.json': { version: 1, slug: 's', steps: WORKED_EXAMPLE } });
    const plan = path.join(dir, 'plan.json');
    const document = path.join(dir, 'sub', 'progress.md');

    const first = runNode(SCRIPT, [plan, document, '--now', '2026-12-11T14:22:00Z'], { cwd: dir });
    assert.equal(first.status, 0, first.stderr);
    const created = fs.readFileSync(document, 'utf8');
    assert.ok(created.startsWith('## Time\n'));
    assert.match(created, /\| Total \| 1h \| 54m \| ≈23m \| 2\/4 done \|/);

    const second = runNode(SCRIPT, [plan, document, '--now', '2026-12-11T14:40:00Z', '--waited', 'T2', '--change', 'T4 dropped'], { cwd: dir });
    assert.equal(second.status, 0, second.stderr);
    const updated = fs.readFileSync(document, 'utf8');
    assert.match(updated, /Updated 2026-12-11 14:40\./);
    assert.match(updated, /\| T2 Rotate tokens \| 20m \| 25m \(waited\) \|/);
    assert.match(updated, /- 2026-12-11 14:40 T4 dropped: total 1h → 1h\n\n---\n$/);
});

test('the command fails with the reason on a missing plan file, an unknown option, a bad time and an unknown waited step', (t) =>
{
    const dir = makeTempDir(t, 'plan-time-bad');
    writeFiles(dir, { 'plan.json': { version: 1, steps: WORKED_EXAMPLE } });
    const plan = path.join(dir, 'plan.json');
    const document = path.join(dir, 'doc.md');

    for (const [args, reason] of [
        [[path.join(dir, 'none.json'), document], /cannot read the plan file/],
        [[plan, document, '--bogus'], /unknown option/],
        [[plan, document, '--now', 'soon'], /--now is not a time/],
        [[plan, document, '--waited', 'T9'], /not a step of the plan/],
        [[plan], /usage/],
    ])
    {
        const result = runNode(SCRIPT, args, { cwd: dir });
        assert.equal(result.status, 1, args.join(' '));
        assert.match(result.stderr, reason);
    }
    assert.equal(fs.existsSync(document), false);
});

// The fix pass: each test below failed before its fix.

test('the command writes the document when run through a symlinked folder', (t) =>
{
    const dir = makeTempDir(t, 'plan-time-link');
    writeFiles(dir, { 'real/plan.json': { version: 1, steps: WORKED_EXAMPLE } });
    fs.mkdirSync(path.join(dir, 'real', 'kit'));
    fs.copyFileSync(SCRIPT, path.join(dir, 'real', 'kit', 'plan-time.mjs'));
    fs.symlinkSync(path.join(dir, 'real'), path.join(dir, 'link'));
    const document = path.join(dir, 'out.md');

    const result = runNode(path.join(dir, 'link', 'kit', 'plan-time.mjs'), [path.join(dir, 'link', 'plan.json'), document, '--now', '2026-12-11T14:22:00Z'], { cwd: dir });

    assert.equal(result.status, 0, result.stderr);
    assert.match(fs.readFileSync(document, 'utf8'), /\| Total \| 1h \| 54m \|/);
});

test('a section with no closing rule stops at a # heading and keeps the bullets after it', () =>
{
    const out = applyTimeSection(`${OLD_SECTION}\n\n# SDD ledger\n\n- 16:06 started\n- T1 done\n`, { steps: WORKED_EXAMPLE, now: NOW });

    assert.ok(out.endsWith('\n---\n\n# SDD ledger\n\n- 16:06 started\n- T1 done\n'), out);
    assert.ok(!out.includes('14:00'));
    assert.ok(!out.split('## Time')[1].split('---')[0].includes('16:06 started'));
});

test('a section with no closing rule stops at a ### heading before a later rule', () =>
{
    const out = applyTimeSection(`${OLD_SECTION}\n\n### Task 1\n\n- step a\n\n---\n\n### Task 2\n`, { steps: WORKED_EXAMPLE, now: NOW });

    assert.ok(out.includes('\n---\n\n### Task 1\n\n- step a\n\n---\n\n### Task 2\n'), out);
    assert.ok(!out.includes('14:00'));
});

test('only a dated change line with a total is kept from the old section', () =>
{
    const old = '## Time\n\n- a note of the user\'s\n- 2026-12-11 14:05 T4 re-estimated: total 1h 5m → 1h\n\n---\n';
    const out = applyTimeSection(old, { steps: WORKED_EXAMPLE, now: NOW });

    assert.ok(out.includes('- 2026-12-11 14:05 T4 re-estimated: total 1h 5m → 1h\n'));
    assert.ok(!out.includes('a note of the user'));
});

test('a ## Time, a # title and a --- inside a fenced code block are not the document\'s own', () =>
{
    const text = '# Plan\n\n```md\n## Time\n---\n# Not a title\n```\n\n~~~\n## Task 0\n~~~\n\n## Task 1\n\nBody.\n';
    const out = applyTimeSection(text, { steps: WORKED_EXAMPLE, now: NOW });

    assert.ok(out.includes('```md\n## Time\n---\n# Not a title\n```\n\n~~~\n## Task 0\n~~~\n\n## Time\n\n| Step'), out);
    assert.ok(out.endsWith('\n---\n\n## Task 1\n\nBody.\n'));

    const again = applyTimeSection(out, { steps: WORKED_EXAMPLE, now: NOW });
    assert.equal(again, out);
});

test('a waited mark stays on a step whose title has a bar', () =>
{
    const steps = [{ id: 'T1', title: 'Pipe | step', status: 'done', estimateMin: 10, startedAt: at('13:00'), doneAt: at('13:20') }];
    const first = applyTimeSection('# P\n', { steps, now: NOW, waited: new Set(['T1']) });
    const second = applyTimeSection(first, { steps, now: NOW });

    assert.match(second, /\| T1 Pipe \\\| step \| 10m \| 20m \(waited\) \|/);
});

test('with only over-by steps open, Total Left is -', () =>
{
    const steps = [{ id: 'T1', title: 'One', status: 'in_progress', estimateMin: 10, startedAt: at('14:02') }];

    assert.ok(render(steps).includes('| Total | 10m | 20m | - | 0/1 done |'));
});

test('a ratio under 0.1 keeps its first significant digit, as the Plan tab does', () =>
{
    const steps = [
        { id: 'T1', title: 'A', status: 'done', estimateMin: 100, startedAt: at('13:00'), doneAt: at('13:05') },
        { id: 'T2', title: 'B', status: 'done', estimateMin: 100, startedAt: at('13:05'), doneAt: at('13:10') },
    ];

    assert.ok(render(steps).some((line) => line.startsWith('Ratio ×0.05 from 2 done steps.')));
});

// The second fix pass.

test('a fence closes only on a bare fence of the same character that is at least as long', () =>
{
    const info = applyTimeSection('# P\n\n```\n```js\n## Time\n```\n\n## Task 1\n', { steps: WORKED_EXAMPLE, now: NOW });
    assert.ok(info.startsWith('# P\n\n```\n```js\n## Time\n```\n\n## Time\n\n| Step'), info);

    const longer = applyTimeSection('# P\n\n````\n```\n## Time\n````\n\n## Task 1\n', { steps: WORKED_EXAMPLE, now: NOW });
    assert.ok(longer.startsWith('# P\n\n````\n```\n## Time\n````\n\n## Time\n\n| Step'), longer);

    const other = applyTimeSection('# P\n\n~~~\n```\n## Time\n~~~\n\n## Task 1\n', { steps: WORKED_EXAMPLE, now: NOW });
    assert.ok(other.startsWith('# P\n\n~~~\n```\n## Time\n~~~\n\n## Time\n\n| Step'), other);
});

test('importing the module when argv[1] is not a file does not throw', () =>
{
    const result = spawnSync(process.execPath, ['-e', `import(${JSON.stringify(SCRIPT)}).then(() => console.log('imported'))`, 'no-such-file'], { encoding: 'utf8' });

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /imported/);
});

test('an unclosed section ends at its first line that is not the script\'s own, so prose and bullets after it stay', () =>
{
    const text = `# Ledger\n\n${OLD_SECTION}\n\nSome prose.\n\n- an ordinary bullet\n\n### Task 1\n\nBody.\n`;
    const dropped = [];
    const out = applyTimeSection(text, { steps: WORKED_EXAMPLE, now: NOW, onDrop: (line) => dropped.push(line) });

    assert.ok(out.endsWith('\n---\n\nSome prose.\n\n- an ordinary bullet\n\n### Task 1\n\nBody.\n'), out);
    assert.ok(!out.includes('14:00'));
    assert.deepEqual(dropped, []);
});

test('an unclosed section at the end of the document keeps the final newline', () =>
{
    const out = applyTimeSection(`# Ledger\n\n${OLD_SECTION}\n`, { steps: WORKED_EXAMPLE, now: NOW });

    assert.ok(out.endsWith('\n---\n'), out);
    assert.equal(out.match(/^## Time$/gm).length, 1);
});

test('a line dropped from inside a closed section goes to onDrop, and the command prints it on stderr', (t) =>
{
    const dropped = [];
    const text = '# L\n\n## Time\n\nA note of the user.\n\n| a | b | c | d | e |\n\n---\n';
    const out = applyTimeSection(text, { steps: WORKED_EXAMPLE, now: NOW, onDrop: (line) => dropped.push(line) });
    assert.deepEqual(dropped, ['A note of the user.']);
    assert.ok(!out.includes('A note of the user.'));

    const dir = makeTempDir(t, 'plan-time-drop');
    writeFiles(dir, { 'plan.json': { version: 1, steps: WORKED_EXAMPLE }, 'doc.md': text });
    const result = runNode(SCRIPT, [path.join(dir, 'plan.json'), path.join(dir, 'doc.md'), '--now', '2026-12-11T14:22:00Z'], { cwd: dir });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /A note of the user\./);
});

// The third fix pass: the script is allowed without a prompt, so its arguments are a boundary.

// A project folder with a plan file, an outside folder beside it, and the command run inside the project.
function makeProject(t)
{
    const base = makeTempDir(t, 'plan-time-guard');
    writeFiles(base, { 'proj/plan.json': { version: 1, steps: WORKED_EXAMPLE }, 'proj/.env': 'SECRET=abc123\n', 'proj/secret.json': 'SECRET=abc123\n' });
    const project = path.join(base, 'proj');
    const run = (args) => runNode(SCRIPT, [...args, '--now', '2026-12-11T14:22:00Z'], { cwd: project });
    return { base, project, run };
}

function assertRefused(result, reason)
{
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, reason);
    assert.ok(!(result.stdout + result.stderr).includes('abc123'), 'content leaked');
}

test('a plan file that is not .json, or not valid JSON, is refused and none of its content is printed', (t) =>
{
    const { project, run } = makeProject(t);

    assertRefused(run(['.env', 'out.md']), /plan file must be a \.json file/);
    assertRefused(run(['secret.json', 'out.md']), /not valid JSON/);
    assert.equal(fs.existsSync(path.join(project, 'out.md')), false);
});

test('a document that is not .md, or lies outside the project, is refused and nothing is written or made', (t) =>
{
    const { base, project, run } = makeProject(t);

    assertRefused(run(['plan.json', 'notes.txt']), /document must be a \.md file/);
    assertRefused(run(['plan.json', '../out/deep/new.md']), /outside the project/);
    assertRefused(run(['plan.json', 'sub/../../out/new.md']), /outside the project/);
    assertRefused(run(['plan.json', path.join(base, 'abs.md')]), /outside the project/);
    assertRefused(run(['../outside.json', 'out.md']), /outside the project/);
    for (const name of ['out', 'abs.md', 'notes.txt']) assert.equal(fs.existsSync(path.join(base, name)), false, name);
    assert.equal(fs.existsSync(path.join(project, 'notes.txt')), false);
});

test('a symlinked folder that points out of the project cannot carry a write', (t) =>
{
    const { base, project, run } = makeProject(t);
    fs.mkdirSync(path.join(base, 'outside'));
    fs.symlinkSync(path.join(base, 'outside'), path.join(project, 'link'));

    assertRefused(run(['plan.json', 'link/new.md']), /outside the project/);
    assertRefused(run(['plan.json', 'link/deeper/new.md']), /outside the project/);
    assert.deepEqual(fs.readdirSync(path.join(base, 'outside')), []);
});

test('anything under .claude or .git is refused, whatever its name', (t) =>
{
    const { project, run } = makeProject(t);
    writeFiles(project, { '.claude/settings.json': '{}\n', '.claude/p.json': { version: 1, steps: WORKED_EXAMPLE } });

    assertRefused(run(['plan.json', '.claude/settings.json']), /document must be a \.md file/);
    assertRefused(run(['plan.json', '.claude/notes.md']), /\.claude or \.git/);
    assertRefused(run(['plan.json', '.git/notes.md']), /\.claude or \.git/);
    assertRefused(run(['.claude/p.json', 'out.md']), /\.claude or \.git/);
    assert.equal(fs.readFileSync(path.join(project, '.claude/settings.json'), 'utf8'), '{}\n');
    assert.equal(fs.existsSync(path.join(project, '.git')), false);
});

test('the project root is the git top-level of the working folder', (t) =>
{
    const repo = makeRepo(t, { 'sub/keep.txt': 'x', 'plan.json': { version: 1, steps: WORKED_EXAMPLE } });
    const sub = path.join(repo, 'sub');

    const inside = runNode(SCRIPT, ['../plan.json', '../docs/ledger.md', '--now', '2026-12-11T14:22:00Z'], { cwd: sub });
    assert.equal(inside.status, 0, inside.stderr);
    assert.ok(fs.existsSync(path.join(repo, 'docs', 'ledger.md')));

    const outside = runNode(SCRIPT, ['../plan.json', '../../escape.md'], { cwd: sub });
    assert.equal(outside.status, 1);
    assert.match(outside.stderr, /outside the project/);
});

test('a rule after an unclosed section closes it only when a line of the script\'s own comes right before it', () =>
{
    const text = `# Ledger\n\n${OLD_SECTION}\n\nUser prose.\n\n---\n\n### Task 1\n`;
    const dropped = [];
    const out = applyTimeSection(text, { steps: WORKED_EXAMPLE, now: NOW, onDrop: (line) => dropped.push(line) });

    assert.ok(out.endsWith('\n---\n\nUser prose.\n\n---\n\n### Task 1\n'), out);
    assert.ok(!out.includes('14:00'));
    assert.deepEqual(dropped, []);
});

test('the second line of a hand-wrapped note is the section\'s own', () =>
{
    const wrapped = OLD_SECTION.replace('shows working time. Updated 2026-12-11 14:00.', 'shows working\ntime. Updated 2026-12-11 14:00.');
    assert.notEqual(wrapped, OLD_SECTION);
    const out = applyTimeSection(`# Ledger\n\n${wrapped}\n\nProse.\n`, { steps: WORKED_EXAMPLE, now: NOW });

    assert.ok(!out.includes('time. Updated 2026-12-11 14:00.'), out);
    assert.ok(out.endsWith('\n---\n\nProse.\n'), out);
});

test('a table of the user\'s own in a closed section is dropped out loud, not counted as the script\'s', () =>
{
    const dropped = [];
    const text = `# L\n\n${OLD_SECTION.replace('## Time\n\n', '## Time\n\n| Name | Value |\n| x | y |\n\n')}\n\n---\n`;
    const out = applyTimeSection(text, { steps: WORKED_EXAMPLE, now: NOW, onDrop: (line) => dropped.push(line) });

    assert.deepEqual(dropped, ['| Name | Value |', '| x | y |']);
    assert.ok(!out.includes('| Name | Value |'));
});

test('a line that starts with inline code does not open a fence', () =>
{
    const out = applyTimeSection('# P\n\n```x``` is inline code.\n\n## Task 1\n', { steps: WORKED_EXAMPLE, now: NOW });

    assert.ok(out.startsWith('# P\n\n```x``` is inline code.\n\n## Time\n\n| Step'), out);
});
