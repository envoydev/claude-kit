// The sync's migration of a repo's .claude/kit/settings.json: old names renamed in place, auto_approve removed, each reported.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { AGENTS, KIT_FILE, makeKit, makeRepo, readKitFile, runNode, syncScript } from './support.mjs';

const SHARED = { 'rules/alpha.md': '# Alpha\n' };
const REPO_FILES = { ...AGENTS, '.claude/kit/repo.json': { name: 'demo' } };
const cleanEnv = () => ({ PATH: process.env.PATH });
const textOf = (repo) => fs.readFileSync(path.join(repo, KIT_FILE), 'utf8');
const syncRepo = (kit, repo, ...flags) => runNode(syncScript(kit), [...flags, repo], { env: cleanEnv() });
const OLD_FILE = { auto_run: 'on', note: 'kept', plan_model: 'fable', pass_score: 80, auto_approve: 'on', unknown_key: { kept: true } };

test('the sync renames each old name in place, keeping its value, its order and the unknown keys, and reports each', (t) =>
{
    const kit = makeKit(t, SHARED);
    const repo = makeRepo(t, { ...REPO_FILES, [KIT_FILE]: OLD_FILE });

    const result = syncRepo(kit, repo);

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /rename auto_run -> autoRun in \.claude\/kit\/settings\.json/);
    assert.match(result.stdout, /rename plan_model -> planModel in \.claude\/kit\/settings\.json/);
    assert.match(result.stdout, /rename pass_score -> passScore in \.claude\/kit\/settings\.json/);
    const file = readKitFile(repo);
    assert.deepEqual(Object.keys(file).slice(0, 5), ['autoRun', 'note', 'planModel', 'passScore', 'unknown_key']);
    assert.deepEqual([file.autoRun, file.planModel, file.passScore, file.note, file.unknown_key], ['on', 'fable', 80, 'kept', { kept: true }]);
    assert.equal(textOf(repo).endsWith('}\n'), true);
    assert.equal(textOf(repo).startsWith('{\n  "autoRun"'), true);
});

test('the sync removes auto_approve once and reports it; a second sync changes nothing and reports nothing', (t) =>
{
    const kit = makeKit(t, SHARED);
    const repo = makeRepo(t, { ...REPO_FILES, [KIT_FILE]: OLD_FILE });

    const first = syncRepo(kit, repo);
    const afterFirst = textOf(repo);
    fs.utimesSync(path.join(repo, KIT_FILE), 1_000, 1_000);
    const second = syncRepo(kit, repo);

    assert.match(first.stdout, /remove auto_approve from \.claude\/kit\/settings\.json/);
    assert.equal(Object.hasOwn(readKitFile(repo), 'auto_approve'), false);
    assert.doesNotMatch(second.stdout, /settings\.json/);
    assert.equal(textOf(repo), afterFirst);
    assert.equal(fs.statSync(path.join(repo, KIT_FILE)).mtimeMs, 1_000_000);
});

test('a file that holds an old name and its new name keeps the new value; the old key is removed and reported', (t) =>
{
    const kit = makeKit(t, SHARED);
    const repo = makeRepo(t, { ...REPO_FILES, [KIT_FILE]: { pass_score: 70, passScore: 85 } });

    const result = syncRepo(kit, repo);

    assert.match(result.stdout, /remove pass_score from \.claude\/kit\/settings\.json/);
    assert.equal(readKitFile(repo).passScore, 85);
    assert.equal(Object.hasOwn(readKitFile(repo), 'pass_score'), false);
});

test('a sync with only a rename to do reports the rename and no other change to the file', (t) =>
{
    const kit = makeKit(t, SHARED);
    const repo = makeRepo(t, REPO_FILES);
    syncRepo(kit, repo);
    const complete = readKitFile(repo);
    const renamed = Object.fromEntries(Object.entries(complete).map(([name, value]) => [name === 'autoRun' ? 'auto_run' : name, value]));
    fs.writeFileSync(path.join(repo, KIT_FILE), `${JSON.stringify(renamed, null, 2)}\n`);

    const result = syncRepo(kit, repo);

    assert.match(result.stdout, /rename auto_run -> autoRun in/);
    assert.doesNotMatch(result.stdout, /(?:update|add) \.claude\/kit\/settings\.json/);
    assert.deepEqual(readKitFile(repo), complete);
    assert.deepEqual(Object.keys(readKitFile(repo)), Object.keys(complete));
});

test('sync --check reports the renames and the removal, exits 1 and writes nothing', (t) =>
{
    const kit = makeKit(t, SHARED);
    const repo = makeRepo(t, { ...REPO_FILES, [KIT_FILE]: OLD_FILE });
    const before = textOf(repo);

    const checked = syncRepo(kit, repo, '--check');

    assert.equal(checked.status, 1);
    assert.match(checked.stdout, /rename auto_run -> autoRun in \.claude\/kit\/settings\.json/);
    assert.match(checked.stdout, /rename plan_model -> planModel in/);
    assert.match(checked.stdout, /remove auto_approve from \.claude\/kit\/settings\.json/);
    assert.equal(textOf(repo), before);
});

test('a file with the new names and no auto_approve gets no rename or removal note', (t) =>
{
    const kit = makeKit(t, SHARED);
    const repo = makeRepo(t, REPO_FILES);
    syncRepo(kit, repo);

    const result = syncRepo(kit, repo, '--check');

    assert.doesNotMatch(result.stdout, /rename |remove .* from \.claude\/kit\/settings\.json/);
});
