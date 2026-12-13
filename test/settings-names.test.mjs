// The camelCase names, the old names an earlier version wrote, the retired auto-approve key and the three scoring-loop keys
// (scoringEnd, scoringRounds, scoringStall), through bin/kit-settings.mjs and bin/settings.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { completeKitSettings, migrateSettings } from '../bin/kit-settings.mjs';
import { AGENTS, DEFAULT_FILE, KIT_FILE, makeSettingsRepo, printSettings, readKitFile, runSettings } from './support.mjs';

const kitFilePath = (repo) => path.join(repo, KIT_FILE);
const readText = (repo) => fs.readFileSync(kitFilePath(repo), 'utf8');
const OLD_FILE = {
    plan_model: 'fable', audit_model: 'haiku', review_model: 'sonnet', implement_model: 'opus', search_model: 'sonnet',
    pass_score: 75, scoring: 'off', auto_run: 'on',
};
const NEW_FILE = {
    planModel: 'fable', auditModel: 'haiku', reviewModel: 'sonnet', implementModel: 'opus', searchModel: 'sonnet',
    passScore: 75, scoring: 'off', autoRun: 'on',
};
const RETIRED_LINE = 'auto_approve is retired: approval follows autoRun - the run approves drafts while auto-run is on, else the user does';

test('a file with only old names reads the same values as one with the new names', (t) =>
{
    const old = printSettings(makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: OLD_FILE }));
    const current = printSettings(makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: NEW_FILE }));

    assert.equal(old.status, 0);
    assert.deepEqual(old.lines, current.lines);
    assert.equal(old.lines.autoRun, `on (${KIT_FILE})`);
    assert.equal(old.lines.passScore, `75 (${KIT_FILE})`);
    assert.equal(old.lines.planModel, `fable (${KIT_FILE})`);
});

test('a file that holds an old name and its new name takes the new one', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { pass_score: 70, passScore: 80, auto_run: 'on', autoRun: 'off' } });

    const { lines } = printSettings(repo);

    assert.equal(lines.passScore, `80 (${KIT_FILE})`);
    assert.equal(lines.autoRun, `off (${KIT_FILE})`);
});

test('auto_approve in a file reads as absent: no line for it, and no other value moves', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { ...DEFAULT_FILE, auto_approve: 'on', autoRun: 'on' } });

    const { status, lines } = printSettings(repo);

    assert.equal(status, 0);
    assert.equal(Object.hasOwn(lines, 'auto_approve'), false);
    assert.equal(Object.hasOwn(lines, 'autoApprove'), false);
    assert.equal(lines.autoRun, `on (${KIT_FILE})`);
});

test('set auto_approve and unset auto_approve exit 1 with the one line and change nothing', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { ...DEFAULT_FILE, auto_approve: 'on' } });
    const before = readText(repo);

    for (const args of [['set', 'auto_approve', 'on'], ['set', 'auto_approve', 'off'], ['unset', 'auto_approve']])
    {
        const result = runSettings(repo, args);

        assert.equal(result.status, 1, args.join(' '));
        assert.equal(result.stderr.trim(), RETIRED_LINE);
        assert.equal(result.stdout, '');
    }
    assert.equal(readText(repo), before);
});

test('set with an old name writes the new name, removes the old one and prints the is-now line first', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { auto_run: 'off', plan_model: 'fable', note: 'kept' } });

    const result = runSettings(repo, ['set', 'auto_run', 'on']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, `auto_run is now autoRun\nautoRun: on (${KIT_FILE})\n`);
    const file = readKitFile(repo);
    assert.deepEqual(Object.keys(file).slice(0, 3), ['autoRun', 'planModel', 'note']);
    assert.equal(file.autoRun, 'on');
    assert.equal(file.planModel, 'fable');
    assert.deepEqual(Object.keys(file).filter((name) => name.includes('_')), []);
});

test('unset with an old name works on the new name and prints the is-now line first', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { ...OLD_FILE } });

    const result = runSettings(repo, ['unset', 'plan_model']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, `plan_model is now planModel\nplanModel: opus (${KIT_FILE})\n`);
    assert.equal(readKitFile(repo).passScore, 75);
    assert.deepEqual(Object.keys(readKitFile(repo)).filter((name) => name.includes('_')), []);
});

test('set with an old name and a bad value changes nothing and prints no is-now line', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { pass_score: 70 } });

    const result = runSettings(repo, ['set', 'pass_score', '101']);

    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(readText(repo), `${JSON.stringify({ pass_score: 70 }, null, 2)}\n`);
});

test('a write never adds a default beside an old name', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { plan_model: 'fable', scoring: 'on' } });

    runSettings(repo, ['set', 'scoring', 'off']);

    const names = Object.keys(readKitFile(repo));
    assert.equal(names.filter((name) => name === 'planModel').length, 1);
    assert.equal(names.includes('plan_model'), false);
    assert.equal(readKitFile(repo).planModel, 'fable');
});

for (const [name, fallback, good, goodShown] of [
    ['scoringRounds', '3', '5', 5],
    ['scoringStall', '3', '10', 10],
    ['scoringEnd', 'rounds', 'level', 'level'],
])
{
    test(`${name} defaults to ${fallback}, with the origin default`, (t) =>
    {
        assert.equal(printSettings(makeSettingsRepo(t)).lines[name], `${fallback} (default)`);
    });

    test(`set ${name} ${good} saves it, prints it and reads back from the file`, (t) =>
    {
        const repo = makeSettingsRepo(t);

        const result = runSettings(repo, ['set', name, good]);

        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.stdout, `${name}: ${good} (${KIT_FILE})\n`);
        assert.equal(readKitFile(repo)[name], goodShown);
        assert.equal(printSettings(repo).lines[name], `${good} (${KIT_FILE})`);
    });

    test(`a ${name} in the file with an unusable value falls to the default and the line says why`, (t) =>
    {
        const bad = name === 'scoringEnd' ? 'forever' : 'many';
        const reason = name === 'scoringEnd' ? "neither 'rounds' nor 'level'" : 'not a whole number from 1 to 10';
        const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { [name]: bad } });

        const result = printSettings(repo);

        assert.equal(result.status, 0);
        assert.equal(result.lines[name], `${fallback} (default - ${name}="${bad}" in ${KIT_FILE} is ${reason})`);
    });

    test(`set ${name} with a bad value exits 1, changes nothing and says why`, (t) =>
    {
        const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { planModel: 'fable' } });
        const before = readText(repo);

        const result = runSettings(repo, ['set', name, name === 'scoringEnd' ? 'forever' : 'many']);

        assert.equal(result.status, 1);
        assert.match(result.stderr, new RegExp(`^${name}="`));
        assert.equal(readText(repo), before);
    });
}

for (const name of ['scoringRounds', 'scoringStall'])
{
    for (const outOfRange of ['0', '11', '-1', '2.5'])
    {
        test(`set ${name} ${outOfRange} is out of range: exit 1, the file unchanged`, (t) =>
        {
            const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { planModel: 'fable' } });
            const before = readText(repo);

            const result = runSettings(repo, ['set', name, outOfRange]);

            assert.equal(result.status, 1);
            assert.match(result.stderr, /is not a whole number from 1 to 10\s*$/);
            assert.equal(readText(repo), before);
        });
    }

    for (const edge of ['1', '10'])
    {
        test(`set ${name} ${edge} is inside the range and is stored as a number`, (t) =>
        {
            const repo = makeSettingsRepo(t);

            const result = runSettings(repo, ['set', name, edge]);

            assert.equal(result.status, 0, result.stderr);
            assert.equal(readKitFile(repo)[name], Number(edge));
        });
    }

    test(`${name} in the file as 0 or 11 falls to the default; as a string of digits it counts`, (t) =>
    {
        for (const value of [0, 11])
        {
            const { lines } = printSettings(makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { [name]: value } }));
            assert.equal(lines[name], `3 (default - ${name}=${value} in ${KIT_FILE} is not a whole number from 1 to 10)`);
        }
        const { lines } = printSettings(makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { [name]: '4' } }));
        assert.equal(lines[name], `4 (${KIT_FILE})`);
    });
}

test('migrateSettings renames an old name in its own place and keeps the value', () =>
{
    const result = migrateSettings({ note: 1, plan_model: 'fable', scoring: 'on', pass_score: 80 });

    assert.deepEqual(result.settings, { note: 1, planModel: 'fable', scoring: 'on', passScore: 80 });
    assert.deepEqual(Object.keys(result.settings), ['note', 'planModel', 'scoring', 'passScore']);
    assert.deepEqual(result.renamed, [['plan_model', 'planModel'], ['pass_score', 'passScore']]);
    assert.deepEqual(result.removed, []);
});

test('migrateSettings drops an old name whose new name is there, keeping the new name where it is', () =>
{
    const result = migrateSettings({ auto_run: 'on', note: 1, autoRun: 'off' });

    assert.deepEqual(Object.keys(result.settings), ['note', 'autoRun']);
    assert.equal(result.settings.autoRun, 'off');
    assert.deepEqual(result.renamed, []);
    assert.deepEqual(result.removed, ['auto_run']);
});

test('migrateSettings drops auto_approve, keeps unknown keys and changes nothing on a second pass', () =>
{
    const first = migrateSettings({ auto_approve: 'on', unknown_key: { kept: true }, auto_run: 'on' });
    const second = migrateSettings(first.settings);

    assert.deepEqual(first.settings, { unknown_key: { kept: true }, autoRun: 'on' });
    assert.deepEqual(first.removed, ['auto_approve']);
    assert.deepEqual(second.settings, first.settings);
    assert.deepEqual(second.renamed, []);
    assert.deepEqual(second.removed, []);
});

test('migrateSettings keeps a __proto__ key as an own key and does not touch the prototype', () =>
{
    const result = migrateSettings(JSON.parse('{"__proto__": {"polluted": true}, "plan_model": "fable"}'));

    assert.equal(Object.hasOwn(result.settings, '__proto__'), true);
    assert.equal(Object.getPrototypeOf(result.settings), Object.prototype);
    assert.equal(result.settings.planModel, 'fable');
});

test('completeKitSettings renames in place, drops auto_approve, adds no default beside an old name, and a second run changes nothing', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { plan_model: 'fable', auto_approve: 'on', note: 'kept', auto_run: 'on' } });

    const first = completeKitSettings(repo);
    const afterFirst = readText(repo);
    const second = completeKitSettings(repo);

    assert.equal(first.ok, true);
    assert.equal(first.changed, true);
    assert.deepEqual(first.renamed, [['plan_model', 'planModel'], ['auto_run', 'autoRun']]);
    assert.deepEqual(first.removed, ['auto_approve']);
    assert.deepEqual(Object.keys(readKitFile(repo)).slice(0, 3), ['planModel', 'note', 'autoRun']);
    assert.equal(readKitFile(repo).planModel, 'fable');
    assert.equal(readKitFile(repo).autoRun, 'on');
    assert.equal(afterFirst.endsWith('\n'), true);
    assert.deepEqual(second, { ok: true, changed: false, renamed: [], removed: [], added: [] });
    assert.equal(readText(repo), afterFirst);
});

test('completeKitSettings with check reports the rename and the removal and writes nothing', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { pass_score: 80, auto_approve: 'off' } });
    const before = readText(repo);

    const result = completeKitSettings(repo, { check: true });

    assert.deepEqual(result.renamed, [['pass_score', 'passScore']]);
    assert.deepEqual(result.removed, ['auto_approve']);
    assert.equal(readText(repo), before);
});
