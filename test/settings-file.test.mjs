// The kit's own settings file, .claude/kit/settings.json, read by bin/kit-settings.mjs and written by bin/settings.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { setKitSetting, setKitSettings, unsetKitSetting } from '../bin/kit-settings.mjs';
import { AGENTS, DEFAULT_FILE, KIT_FILE, REAL_KIT, cannotLockFolders, makeSettingsRepo, makeTempDir, printSettings, runNode, runSettings, writeFiles } from './support.mjs';

const kitFilePath = (repo) => path.join(repo, KIT_FILE);
const MODEL_REASON = 'is not one of sonnet, opus, haiku, fable';
const SCORE_REASON = 'is not a whole number from 1 to 100';
const SWITCH_REASON = "is neither 'on' nor 'off'";
const COMMITTED_IGNORED = 'is ignored: set it in .claude/settings.local.json';

test('a value in the kit file outranks its variable and names the file as its origin', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { planModel: 'fable', passScore: 95, searchModel: 'opus' } });

    const { lines } = printSettings(repo, { KIT_PLAN_MODEL: 'haiku', KIT_PASS_SCORE: '80', KIT_SEARCH_MODEL: 'sonnet' });

    assert.equal(lines.planModel, `fable (${KIT_FILE})`);
    assert.equal(lines.passScore, `95 (${KIT_FILE})`);
    assert.equal(lines.searchModel, `opus (${KIT_FILE})`);
});

test("the audit model is the plan model's value when that comes from the kit file, and the audit model in the file outranks the variable", (t) =>
{
    const fallingThrough = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { planModel: 'fable' } });
    const own = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { auditModel: 'haiku' } });

    const fromPlan = printSettings(fallingThrough, { KIT_AUDIT_MODEL: '' }).lines;
    const fromFile = printSettings(own, { KIT_AUDIT_MODEL: 'sonnet', KIT_PLAN_MODEL: 'fable' }).lines;

    assert.equal(fromPlan.auditModel, 'fable (planModel)');
    assert.equal(fromFile.auditModel, `haiku (${KIT_FILE})`);
    assert.equal(fromFile.planModel, 'fable (KIT_PLAN_MODEL)');
});

test('a pass score written as a string of digits in the kit file counts', (t) =>
{
    const { lines } = printSettings(makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { passScore: '96' } }));

    assert.equal(lines.passScore, `96 (${KIT_FILE})`);
});

test('a variable still counts for a name the kit file does not hold', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { planModel: 'fable' } });

    const { lines } = printSettings(repo, { KIT_REVIEW_MODEL: 'haiku' });

    assert.equal(lines.reviewModel, 'haiku (KIT_REVIEW_MODEL)');
    assert.equal(lines.implementModel, "sonnet (the audit-editor agent's own)");
});

test('the kit file may switch scoring and auto-run, and outranks their variables', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { scoring: 'off', autoRun: 'on' } });

    const { lines } = printSettings(repo, { KIT_SCORING: 'on', KIT_AUTO_RUN: 'off' });

    assert.equal(lines.scoring, `off (${KIT_FILE})`);
    assert.equal(lines.autoRun, `on (${KIT_FILE})`);
});

test('the kit file outranks a variable the committed settings file names, which is otherwise ignored', (t) =>
{
    const repo = makeSettingsRepo(t, {
        ...AGENTS,
        '.claude/settings.json': { env: { KIT_SCORING: 'off', KIT_AUTO_RUN: 'on' } },
        [KIT_FILE]: { scoring: 'off' },
    });

    const { lines } = printSettings(repo, { KIT_SCORING: 'off', KIT_AUTO_RUN: 'on' });

    assert.equal(lines.scoring, `off (${KIT_FILE})`);
    assert.equal(lines.autoRun, `off (default - KIT_AUTO_RUN in .claude/settings.json ${COMMITTED_IGNORED})`);
});

for (const [name, fileValue, variables, expected] of [
    ['planModel', 'gpt', {}, `opus (the audit-planner agent's own - planModel="gpt" in ${KIT_FILE} ${MODEL_REASON})`],
    ['auditModel', 'gpt', {}, `opus (planModel - auditModel="gpt" in ${KIT_FILE} ${MODEL_REASON})`],
    ['reviewModel', 7, {}, `opus (the plan-grader agent's own - reviewModel=7 in ${KIT_FILE} ${MODEL_REASON})`],
    ['implementModel', 'Opus', { KIT_IMPLEMENT_MODEL: 'haiku' }, `haiku (KIT_IMPLEMENT_MODEL - implementModel="Opus" in ${KIT_FILE} ${MODEL_REASON})`],
    ['searchModel', 'gpt', {}, `haiku (default - searchModel="gpt" in ${KIT_FILE} ${MODEL_REASON})`],
    ['searchModel', 'gpt', { KIT_SEARCH_MODEL: 'sonnet' }, `sonnet (KIT_SEARCH_MODEL - searchModel="gpt" in ${KIT_FILE} ${MODEL_REASON})`],
    ['passScore', 0, {}, `90 (default - passScore=0 in ${KIT_FILE} ${SCORE_REASON})`],
    ['passScore', 101, {}, `90 (default - passScore=101 in ${KIT_FILE} ${SCORE_REASON})`],
    ['passScore', 9.5, {}, `90 (default - passScore=9.5 in ${KIT_FILE} ${SCORE_REASON})`],
    ['passScore', [95], {}, `90 (default - passScore=[95] in ${KIT_FILE} ${SCORE_REASON})`],
    ['passScore', true, {}, `90 (default - passScore=true in ${KIT_FILE} ${SCORE_REASON})`],
    ['passScore', 'ninety', { KIT_PASS_SCORE: '85' }, `85 (KIT_PASS_SCORE - passScore="ninety" in ${KIT_FILE} ${SCORE_REASON})`],
    ['scoring', 'maybe', {}, `on (default - scoring="maybe" in ${KIT_FILE} ${SWITCH_REASON})`],
    ['scoring', true, { KIT_SCORING: 'off' }, `off (KIT_SCORING - scoring=true in ${KIT_FILE} ${SWITCH_REASON})`],
    ['autoRun', 'yes', {}, `off (default - autoRun="yes" in ${KIT_FILE} ${SWITCH_REASON})`],
])
{
    test(`${name}='${fileValue}' in the kit file is unusable: the result falls through and the line says why`, (t) =>
    {
        const { status, lines } = printSettings(makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { [name]: fileValue } }), variables);

        assert.equal(status, 0);
        assert.equal(lines[name], expected);
    });
}

test('an unusable switch in the kit file falls through to the ignored committed variable and says both', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, '.claude/settings.json': { env: { KIT_SCORING: 'off' } }, [KIT_FILE]: { scoring: 'maybe' } });

    const { lines } = printSettings(repo);

    assert.equal(lines.scoring, `on (default - KIT_SCORING in .claude/settings.json ${COMMITTED_IGNORED} - scoring="maybe" in ${KIT_FILE} ${SWITCH_REASON})`);
});

for (const [label, content] of [['not JSON', '{ not json'], ['a JSON array', '[1, 2]'], ['a JSON string', '"fable"'], ['empty', '']])
{
    test(`a kit file that is ${label} counts as empty and is not reported`, (t) =>
    {
        const { status, lines } = printSettings(makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: content }), { KIT_PLAN_MODEL: 'haiku' });

        assert.equal(status, 0);
        assert.equal(lines.planModel, 'haiku (KIT_PLAN_MODEL)');
        assert.equal(lines.passScore, '90 (default)');
    });
}

test('set writes the value, prints where it went and outranks the variable at once', (t) =>
{
    const repo = makeSettingsRepo(t);

    const result = runSettings(repo, ['set', 'planModel', 'fable'], { KIT_PLAN_MODEL: 'haiku' });

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, `planModel: fable (${KIT_FILE})\n`);
    assert.equal(fs.readFileSync(kitFilePath(repo), 'utf8'), `${JSON.stringify({ ...DEFAULT_FILE, planModel: 'fable', auditModel: 'fable' }, null, 2)}\n`);
    assert.equal(printSettings(repo, { KIT_PLAN_MODEL: 'haiku' }).lines.planModel, `fable (${KIT_FILE})`);
});

for (const [name, value, variables] of [
    ['autoRun', 'on', {}],
    ['scoring', 'off', {}],
    ['autoRun', 'off', { KIT_AUTO_RUN: 'on' }],
])
{
    test(`set ${name} ${value} writes the switch and prints it, whatever the variable says`, (t) =>
    {
        const repo = makeSettingsRepo(t);

        const result = runSettings(repo, ['set', name, value], variables);

        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.stdout, `${name}: ${value} (${KIT_FILE})\n`);
        assert.deepEqual(JSON.parse(fs.readFileSync(kitFilePath(repo), 'utf8')), { ...DEFAULT_FILE, ...(variables.KIT_AUTO_RUN === undefined ? {} : { autoRun: 'on' }), [name]: value });
    });
}

test('set keeps every other key already in the file, unknown ones too, and stores the score as a number', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { searchModel: 'sonnet', note: { kept: true } } });

    const result = runSettings(repo, ['set', 'passScore', '95']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, `passScore: 95 (${KIT_FILE})\n`);
    assert.deepEqual(JSON.parse(fs.readFileSync(kitFilePath(repo), 'utf8')), { searchModel: 'sonnet', note: { kept: true }, passScore: 95, ...Object.fromEntries(Object.entries(DEFAULT_FILE).filter(([name]) => !['searchModel', 'passScore'].includes(name))) });
});

for (const [label, args, existing] of [
    ['a name the file may not hold', ['set', 'plan_modle', 'fable'], '{"searchModel":"opus"}'],
    ['a model the dispatch cannot take', ['set', 'planModel', 'gpt'], '{"searchModel":"opus"}'],
    ['an audit model the dispatch cannot take', ['set', 'auditModel', 'gpt'], '{"searchModel":"opus"}'],
    ['a switch that is neither on nor off', ['set', 'scoring', 'maybe'], '{"searchModel":"opus"}'],
    ['an auto-run that is not on or off', ['set', 'autoRun', 'true'], '{"searchModel":"opus"}'],
    ['a score above 100', ['set', 'passScore', '101'], '{"searchModel":"opus"}'],
    ['a score that is not a number', ['set', 'passScore', 'ninety'], '{"searchModel":"opus"}'],
    ['a file that is a JSON array', ['set', 'planModel', 'fable'], '[1, 2]'],
    ['a file that is not JSON', ['set', 'autoRun', 'on'], '{ not json'],
    ['a name to unset the file may not hold', ['unset', 'plan_modle'], '{"searchModel":"opus"}'],
    ['an unset onto a file that is a JSON array', ['unset', 'planModel'], '[1, 2]'],
])
{
    test(`${label} exits 1 with the reason on stderr and leaves the file as it was`, (t) =>
    {
        const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: existing });

        const result = runSettings(repo, args);

        assert.equal(result.status, 1);
        assert.notEqual(result.stderr.trim(), '');
        assert.equal(result.stdout, '');
        assert.equal(fs.readFileSync(kitFilePath(repo), 'utf8'), existing);
    });
}

test('a set onto a file that is not an object says to fix or delete it', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: '[1, 2]' });

    const result = runSettings(repo, ['set', 'planModel', 'fable']);

    assert.match(result.stderr, /fix or delete/);
});

test('a failed set with no file creates none', (t) =>
{
    const repo = makeSettingsRepo(t);

    const result = runSettings(repo, ['set', 'scoring', 'maybe']);

    assert.equal(result.status, 1);
    assert.equal(fs.existsSync(kitFilePath(repo)), false);
});

test('unset removes the name and prints the line it falls back to', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { planModel: 'fable', searchModel: 'sonnet' } });

    const result = runSettings(repo, ['unset', 'planModel']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, `planModel: opus (${KIT_FILE})\n`);
    assert.deepEqual(JSON.parse(fs.readFileSync(kitFilePath(repo), 'utf8')), { ...DEFAULT_FILE, searchModel: 'sonnet' });
});

test('set auditModel saves it beside the plan model, and unset removes it so it follows the plan model again', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { planModel: 'fable' } });

    const saved = runSettings(repo, ['set', 'auditModel', 'opus']);
    const removed = runSettings(repo, ['unset', 'auditModel']);

    assert.equal(saved.status, 0, saved.stderr);
    assert.equal(saved.stdout, `auditModel: opus (${KIT_FILE})\n`);
    assert.equal(removed.status, 0, removed.stderr);
    assert.equal(removed.stdout, `auditModel: fable (${KIT_FILE})\n`);
    assert.deepEqual(JSON.parse(fs.readFileSync(kitFilePath(repo), 'utf8')), { ...DEFAULT_FILE, planModel: 'fable', auditModel: 'fable' });
});

test('unset autoRun removes the switch and prints its default, whatever KIT_AUTO_RUN says', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { autoRun: 'on', scoring: 'off' } });

    const result = runSettings(repo, ['unset', 'autoRun'], { KIT_AUTO_RUN: 'on' });

    assert.equal(result.stdout, `autoRun: off (${KIT_FILE})\n`);
    assert.deepEqual(JSON.parse(fs.readFileSync(kitFilePath(repo), 'utf8')), { ...DEFAULT_FILE, scoring: 'off', autoRun: 'off' });
});

test('unset of the only name keeps the file full, the name back with its default and not its variable value', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { planModel: 'fable' } });

    const result = runSettings(repo, ['unset', 'planModel'], { KIT_PLAN_MODEL: 'haiku' });

    assert.equal(result.stdout, `planModel: opus (${KIT_FILE})\n`);
    assert.deepEqual(JSON.parse(fs.readFileSync(kitFilePath(repo), 'utf8')), DEFAULT_FILE);
});

test('unset of a name that is not in the file completes the file with its default', (t) =>
{
    const repo = makeSettingsRepo(t);

    const result = runSettings(repo, ['unset', 'passScore']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, `passScore: 90 (${KIT_FILE})\n`);
    assert.deepEqual(JSON.parse(fs.readFileSync(kitFilePath(repo), 'utf8')), DEFAULT_FILE);
});

for (const args of [['frobnicate'], ['set'], ['set', 'planModel'], ['set', 'planModel', 'fable', 'now'], ['unset'], ['unset', 'planModel', 'searchModel']])
{
    test(`'${args.join(' ')}' exits 1 with the usage on stderr`, (t) =>
    {
        const result = runSettings(makeSettingsRepo(t), args);

        assert.equal(result.status, 1);
        assert.match(result.stderr, /^usage: /);
        assert.equal(result.stdout, '');
    });
}

test('setKitSetting creates the folder the file lives in when it is missing', (t) =>
{
    const root = makeTempDir(t, 'bare');

    const result = setKitSetting(root, 'searchModel', 'opus');

    assert.deepEqual(result, { ok: true });
    assert.deepEqual(JSON.parse(fs.readFileSync(kitFilePath(root), 'utf8')), { searchModel: 'opus', passScore: 90, scoring: 'on', autoRun: 'off', scoringEnd: 'rounds', scoringRounds: 3, scoringStall: 3 });
});

test('setKitSetting returns the failure when the file cannot be written, and unsetKitSetting does too', (t) =>
{
    if (cannotLockFolders()) return t.skip('a read-only folder does not stop root, and cannot be made on Windows');
    const emptyFolderRoot = makeTempDir(t, 'bare');
    const emptyFolder = path.join(emptyFolderRoot, '.claude/kit');
    fs.mkdirSync(emptyFolder, { recursive: true });
    fs.chmodSync(emptyFolder, 0o555);
    const filledFolderRoot = makeTempDir(t, 'bare');
    writeFiles(filledFolderRoot, { [KIT_FILE]: { planModel: 'fable' } });
    const filledFolder = path.join(filledFolderRoot, '.claude/kit');
    fs.chmodSync(filledFolder, 0o555);
    try
    {
        const failedSet = setKitSetting(emptyFolderRoot, 'searchModel', 'opus');
        const failedUnset = unsetKitSetting(filledFolderRoot, 'planModel');

        assert.equal(failedSet.ok, false);
        assert.match(failedSet.error, /cannot be written/);
        assert.equal(failedUnset.ok, false);
        assert.match(failedUnset.error, /cannot be written/);
        assert.deepEqual(fs.readdirSync(emptyFolder), []);
        assert.deepEqual(fs.readdirSync(filledFolder), ['settings.json']);
    }
    finally
    {
        fs.chmodSync(emptyFolder, 0o755);
        fs.chmodSync(filledFolder, 0o755);
    }
});

test('a write leaves no temporary file beside the settings file', (t) =>
{
    const root = makeTempDir(t, 'bare');

    setKitSetting(root, 'planModel', 'fable');
    setKitSetting(root, 'scoring', 'off');

    assert.deepEqual(fs.readdirSync(path.join(root, '.claude/kit')), ['settings.json']);
});

test('setKitSettings writes every pair at once, or none when one of them is unusable', (t) =>
{
    const root = makeTempDir(t, 'bare');
    const written = setKitSettings(root, [{ setting: 'planModel', value: 'fable' }, { setting: 'reviewModel', value: 'opus' }]);
    const before = fs.readFileSync(kitFilePath(root), 'utf8');

    const refused = setKitSettings(root, [{ setting: 'planModel', value: 'haiku' }, { setting: 'reviewModel', value: 'gpt' }]);

    assert.deepEqual(written, { ok: true });
    assert.equal(refused.ok, false);
    assert.match(refused.error, /reviewModel="gpt"/);
    assert.equal(fs.readFileSync(kitFilePath(root), 'utf8'), before);
    assert.deepEqual(JSON.parse(before), { planModel: 'fable', reviewModel: 'opus', auditModel: 'fable', searchModel: 'haiku', passScore: 90, scoring: 'on', autoRun: 'off', scoringEnd: 'rounds', scoringRounds: 3, scoringStall: 3 });
});

test('setKitSettings writes nothing, and creates no file, when the first pair is the unusable one', (t) =>
{
    const root = makeTempDir(t, 'bare');

    const refused = setKitSettings(root, [{ setting: 'planModel', value: 'gpt' }, { setting: 'reviewModel', value: 'opus' }]);

    assert.equal(refused.ok, false);
    assert.equal(fs.existsSync(kitFilePath(root)), false);
});

test('a kit file that cannot be read is reported by a set, and treated as empty by a print', (t) =>
{
    const repo = makeSettingsRepo(t, AGENTS);
    fs.mkdirSync(kitFilePath(repo), { recursive: true });

    const set = runSettings(repo, ['set', 'planModel', 'fable']);
    const printed = printSettings(repo);

    assert.equal(set.status, 1);
    assert.match(set.stderr, /cannot be read/);
    assert.equal(printed.status, 0);
    assert.equal(printed.lines.planModel, "opus (the audit-planner agent's own)");
});

test('set and unset are refused where the script does not sit in .claude/kit, so no file lands outside a repo', (t) =>
{
    const outer = makeTempDir(t, 'outer');
    const scripts = path.join(outer, 'inner', 'bin');
    fs.mkdirSync(scripts, { recursive: true });
    for (const script of ['settings.mjs', 'kit-settings.mjs', 'constants.mjs'])
        fs.copyFileSync(path.join(REAL_KIT, 'bin', script), path.join(scripts, script));
    const run = (args) => runNode(path.join(scripts, 'settings.mjs'), args, { env: { PATH: process.env.PATH } });

    const refusedSet = run(['set', 'planModel', 'fable']);
    const refusedUnset = run(['unset', 'planModel']);
    const printed = run([]);

    for (const refused of [refusedSet, refusedUnset])
    {
        assert.equal(refused.status, 1);
        assert.match(refused.stderr, /\.claude\/kit\/settings\.mjs/);
        assert.equal(refused.stdout, '');
    }
    assert.equal(fs.existsSync(path.join(outer, '.claude')), false);
    assert.equal(printed.status, 0, printed.stderr);
    assert.match(printed.stdout, /^passScore: 90 \(default\)/);
});
