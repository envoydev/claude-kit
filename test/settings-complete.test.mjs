// The kit's file always holds all eleven names (the owner's ruling, 2026-11-21): written complete by every save, by the status
// hook on a request, and by the sync.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { completeKitSettings, setKitSetting, unsetKitSetting } from '../bin/kit-settings.mjs';
import {
    AGENTS, KIT_FILE, makeHookRepo, makeKit, makeRepo, makeSettingsRepo, makeTempDir, promptInput, readKitFile, runHook, runNode, runSettings,
    syncScript,
} from './support.mjs';

const NAMES = ['planModel', 'auditModel', 'reviewModel', 'implementModel', 'searchModel', 'passScore', 'scoring', 'autoRun', 'scoringEnd', 'scoringRounds', 'scoringStall'];
const DEFAULTS = {
    planModel: 'opus', auditModel: 'opus', reviewModel: 'opus', implementModel: 'sonnet', searchModel: 'haiku',
    passScore: 90, scoring: 'on', autoRun: 'off', scoringEnd: 'rounds', scoringRounds: 3, scoringStall: 3,
};
const kitFilePath = (repo) => path.join(repo, KIT_FILE);
const readText = (repo) => fs.readFileSync(kitFilePath(repo), 'utf8');

test('a set on a repo with no file writes all eleven names, the pass score as a number', (t) =>
{
    const repo = makeSettingsRepo(t);

    const result = runSettings(repo, ['set', 'autoRun', 'on']);

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readKitFile(repo), { ...DEFAULTS, autoRun: 'on' });
    assert.deepEqual(Object.keys(readKitFile(repo)).sort(), [...NAMES].sort());
    assert.equal(typeof readKitFile(repo).passScore, 'number');
});

test('a set fills each missing name with its default, never a KIT_* variable, and the audit model follows the plan model it just got', (t) =>
{
    const repo = makeSettingsRepo(t);

    runSettings(repo, ['set', 'planModel', 'fable'], { KIT_SEARCH_MODEL: 'sonnet', KIT_PASS_SCORE: '75', KIT_SCORING: 'off', KIT_REVIEW_MODEL: 'haiku' });

    assert.deepEqual(readKitFile(repo), { ...DEFAULTS, planModel: 'fable', auditModel: 'fable' });
});

test('a set keeps the names, values and order the file has, and adds the missing names after them in the fixed order', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { autoRun: 'on', planModel: 'fable', note: 'kept', searchModel: 'opus' } });

    setKitSetting(repo, 'scoring', 'off');

    assert.deepEqual(Object.keys(readKitFile(repo)), ['autoRun', 'planModel', 'note', 'searchModel', 'scoring', 'auditModel', 'reviewModel', 'implementModel', 'passScore', 'scoringEnd', 'scoringRounds', 'scoringStall']);
    assert.deepEqual(readKitFile(repo), {
        autoRun: 'on', planModel: 'fable', note: 'kept', searchModel: 'opus', scoring: 'off',
        auditModel: 'fable', reviewModel: 'opus', implementModel: 'sonnet', passScore: 90, scoringEnd: 'rounds', scoringRounds: 3, scoringStall: 3,
    });
});

test('an unset puts the name back in its own place with its default, never a KIT_* variable - the choice is dropped', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { ...DEFAULTS, planModel: 'fable', searchModel: 'opus' } });

    const withVariable = runSettings(repo, ['unset', 'planModel'], { KIT_PLAN_MODEL: 'haiku' });
    assert.equal(withVariable.status, 0, withVariable.stderr);
    assert.equal(withVariable.stdout.trim(), `planModel: opus (${KIT_FILE})`);
    assert.deepEqual(readKitFile(repo), { ...DEFAULTS, searchModel: 'opus' });

    runSettings(repo, ['set', 'planModel', 'fable']);
    const withDefault = runSettings(repo, ['unset', 'planModel']);
    assert.equal(withDefault.stdout.trim(), `planModel: opus (${KIT_FILE})`);
    assert.deepEqual(Object.keys(readKitFile(repo)), NAMES);
    assert.deepEqual(readKitFile(repo), { ...DEFAULTS, searchModel: 'opus' });
});

test('an unset on a partial file completes it, and an unset that changes nothing writes nothing', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: { autoRun: 'on', scoring: 'off' } });

    unsetKitSetting(repo, 'scoring');

    assert.deepEqual(readKitFile(repo), { autoRun: 'on', scoring: 'on', ...Object.fromEntries(NAMES.filter((name) => !['scoring', 'autoRun'].includes(name)).map((name) => [name, DEFAULTS[name]])) });
    const before = readText(repo);
    fs.utimesSync(kitFilePath(repo), 1_000, 1_000);

    unsetKitSetting(repo, 'scoring');

    assert.equal(readText(repo), before);
    assert.equal(fs.statSync(kitFilePath(repo)).mtimeMs, 1_000_000);
});

test('an unset or a set on a file that is not JSON leaves it as it is and fails', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, [KIT_FILE]: '{ not json' });

    const result = runSettings(repo, ['unset', 'planModel']);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /fix or delete it/);
    assert.equal(readText(repo), '{ not json');
});

test('the hook writes the full file for a request when the file is absent, from defaults and never from a KIT_* variable', (t) =>
{
    const repo = makeHookRepo(t);

    const { status, output } = runHook(repo, promptInput(), { KIT_SEARCH_MODEL: 'sonnet', KIT_AUTO_RUN: 'on', KIT_SCORING: 'off', KIT_PASS_SCORE: '70', KIT_PLAN_MODEL: 'fable' });

    assert.equal(status, 0);
    assert.deepEqual(readKitFile(repo), DEFAULTS);
    assert.deepEqual(Object.keys(readKitFile(repo)), NAMES);
    const context = output.hookSpecificOutput.additionalContext;
    for (const name of NAMES) assert.ok(context.includes(`${name}=`), name);
    assert.equal(context.match(new RegExp(`\\(${KIT_FILE.replaceAll('.', '\\.')}\\);`, 'g')).length, NAMES.length);
    assert.ok(context.includes(`searchModel=haiku (${KIT_FILE});`));
});

test('the hook completes a partial file from defaults, never from a KIT_* variable', (t) =>
{
    const repo = makeHookRepo(t, { [KIT_FILE]: { planModel: 'fable' } });

    runHook(repo, promptInput(), { KIT_REVIEW_MODEL: 'haiku', KIT_SCORING: 'off' });

    assert.deepEqual(readKitFile(repo), { ...DEFAULTS, planModel: 'fable', auditModel: 'fable' });
});

test('a chat save on a partial file completes it from defaults, never from a KIT_* variable', (t) =>
{
    const repo = makeHookRepo(t, { [KIT_FILE]: { planModel: 'fable' } });

    const { output } = runHook(repo, promptInput('auto run on'), { KIT_REVIEW_MODEL: 'haiku', KIT_SCORING: 'off' });

    assert.deepEqual(readKitFile(repo), { ...DEFAULTS, planModel: 'fable', auditModel: 'fable', autoRun: 'on' });
    assert.ok(output.hookSpecificOutput.additionalContext.includes(`autoRun=on (${KIT_FILE});`));
});

test('a variable has no effect on the status line once the file is complete', (t) =>
{
    const repo = makeHookRepo(t, { [KIT_FILE]: DEFAULTS });

    const { output } = runHook(repo, promptInput(), { KIT_REVIEW_MODEL: 'haiku' });

    const context = output.hookSpecificOutput.additionalContext;
    assert.ok(context.includes(`passScore=90 (${KIT_FILE});`));
    assert.ok(context.includes(`reviewModel=opus (${KIT_FILE});`));
});

test('the hook completes a partial file in place: names, values and order kept, the missing names after them', (t) =>
{
    const repo = makeHookRepo(t, { [KIT_FILE]: { autoRun: 'on', planModel: 'fable', note: 'kept' } });

    const { output } = runHook(repo, promptInput());

    assert.deepEqual(Object.keys(readKitFile(repo)), ['autoRun', 'planModel', 'note', 'auditModel', 'reviewModel', 'implementModel', 'searchModel', 'passScore', 'scoring', 'scoringEnd', 'scoringRounds', 'scoringStall']);
    assert.deepEqual(readKitFile(repo), {
        autoRun: 'on', planModel: 'fable', note: 'kept', auditModel: 'fable', reviewModel: 'opus', implementModel: 'sonnet',
        searchModel: 'haiku', passScore: 90, scoring: 'on', scoringEnd: 'rounds', scoringRounds: 3, scoringStall: 3,
    });
    assert.ok(output.hookSpecificOutput.additionalContext.includes(`auditModel=fable (${KIT_FILE});`));
});

test('the hook never rewrites a complete file: its bytes and its modification time stay', (t) =>
{
    const compact = `${JSON.stringify({ ...DEFAULTS, autoRun: 'on' })}`;
    const repo = makeHookRepo(t, { [KIT_FILE]: compact });
    fs.utimesSync(kitFilePath(repo), 1_000, 1_000);

    runHook(repo, promptInput());
    runHook(repo, promptInput(), { KIT_AUTO_RUN: 'off' });

    assert.equal(readText(repo), compact);
    assert.equal(fs.statSync(kitFilePath(repo)).mtimeMs, 1_000_000);
});

test('the hook never rewrites a file that does not parse, and the request still goes through', (t) =>
{
    const repo = makeHookRepo(t, { [KIT_FILE]: '{ not json' });
    fs.utimesSync(kitFilePath(repo), 1_000, 1_000);

    const { status, output, stderr } = runHook(repo, promptInput());

    assert.equal(status, 0);
    assert.equal(stderr, '');
    assert.ok(output.hookSpecificOutput.additionalContext.includes('autoRun=off (default);'));
    assert.equal(readText(repo), '{ not json');
    assert.equal(fs.statSync(kitFilePath(repo)).mtimeMs, 1_000_000);
});

test('a saved choice on a request also completes the file', (t) =>
{
    const repo = makeHookRepo(t);

    runHook(repo, promptInput('plan model fable'));

    assert.deepEqual(readKitFile(repo), { ...DEFAULTS, planModel: 'fable', auditModel: 'fable' });
});

test('a name with no storable value is left out, and the next run does not rewrite the file for it', (t) =>
{
    const root = makeTempDir(t, 'no-agents');

    const first = completeKitSettings(root);
    const afterFirst = readText(root);
    fs.utimesSync(kitFilePath(root), 1_000, 1_000);
    const second = completeKitSettings(root);

    assert.deepEqual(first, { ok: true, changed: true, renamed: [], removed: [], added: ['searchModel', 'passScore', 'scoring', 'autoRun', 'scoringEnd', 'scoringRounds', 'scoringStall'] });
    assert.deepEqual(readKitFile(root), { searchModel: 'haiku', passScore: 90, scoring: 'on', autoRun: 'off', scoringEnd: 'rounds', scoringRounds: 3, scoringStall: 3 });
    assert.deepEqual(second, { ok: true, changed: false, renamed: [], removed: [], added: [] });
    assert.equal(readText(root), afterFirst);
    assert.equal(fs.statSync(kitFilePath(root)).mtimeMs, 1_000_000);
});

test('a check completion says what it would do and writes nothing', (t) =>
{
    const repo = makeSettingsRepo(t);

    const result = completeKitSettings(repo, { check: true });

    assert.deepEqual(result, { ok: true, changed: true, renamed: [], removed: [], added: Object.keys(DEFAULTS) });
    assert.equal(fs.existsSync(kitFilePath(repo)), false);
});

const SHARED = { 'rules/alpha.md': '# Alpha\n' };
const REPO_FILES = { ...AGENTS, '.claude/kit/repo.json': { name: 'demo' } };
const cleanEnv = (variables = {}) => ({ PATH: process.env.PATH, ...variables });

test("a sync completes a repo's file with an empty environment: the sync's own KIT_* variables never reach it", (t) =>
{
    const kit = makeKit(t, SHARED);
    const repo = makeRepo(t, { ...REPO_FILES, [KIT_FILE]: { autoRun: 'on' } });

    const result = runNode(syncScript(kit), [repo], { env: cleanEnv({ KIT_PLAN_MODEL: 'fable', KIT_PASS_SCORE: '70', KIT_SCORING: 'off' }) });

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readKitFile(repo), { ...DEFAULTS, autoRun: 'on' });
    assert.deepEqual(Object.keys(readKitFile(repo)), ['autoRun', 'planModel', 'auditModel', 'reviewModel', 'implementModel', 'searchModel', 'passScore', 'scoring', 'scoringEnd', 'scoringRounds', 'scoringStall']);
    assert.match(result.stdout, /update \.claude\/kit\/settings\.json/);
});

test('a sync writes the full file where a repo has none, leaves a complete one alone and reports nothing for it', (t) =>
{
    const kit = makeKit(t, SHARED);
    const repo = makeRepo(t, REPO_FILES);

    const first = runNode(syncScript(kit), [repo], { env: cleanEnv() });
    assert.match(first.stdout, /add \.claude\/kit\/settings\.json/);
    assert.deepEqual(readKitFile(repo), DEFAULTS);
    fs.utimesSync(kitFilePath(repo), 1_000, 1_000);

    const second = runNode(syncScript(kit), [repo], { env: cleanEnv() });

    assert.doesNotMatch(second.stdout, /settings\.json/);
    assert.equal(fs.statSync(kitFilePath(repo)).mtimeMs, 1_000_000);
});

test('a sync check names the completion and writes nothing; a file that does not parse is kept and named', (t) =>
{
    const kit = makeKit(t, SHARED);
    const repo = makeRepo(t, REPO_FILES);
    const broken = makeRepo(t, { ...REPO_FILES, [KIT_FILE]: '{ not json' });

    const checked = runNode(syncScript(kit), ['--check', repo], { env: cleanEnv() });
    const kept = runNode(syncScript(kit), [broken], { env: cleanEnv() });

    assert.equal(checked.status, 1);
    assert.match(checked.stdout, /add \.claude\/kit\/settings\.json/);
    assert.equal(fs.existsSync(kitFilePath(repo)), false);
    assert.match(kept.stdout, /kept \.claude\/kit\/settings\.json is not a JSON object - fix or delete it/);
    assert.equal(readText(broken), '{ not json');
});
