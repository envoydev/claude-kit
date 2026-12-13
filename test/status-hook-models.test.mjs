// bin/status-hook.mjs: the model choices a request makes, saved in the kit's own settings file.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { DEFAULT_FILE, KIT_FILE, assertSavedInFile, makeHookRepo, promptInput, readKitFile, runHook } from './support.mjs';

const MODEL_VARIABLES = ['KIT_PLAN_MODEL', 'KIT_AUDIT_MODEL', 'KIT_REVIEW_MODEL', 'KIT_IMPLEMENT_MODEL', 'KIT_SEARCH_MODEL'];
const LABELS = { planModel: 'plan', auditModel: 'audit', reviewModel: 'review', implementModel: 'implement', searchModel: 'search' };
const otherModel = (model) => (model === 'sonnet' ? 'opus' : 'sonnet');
const contextOf = (output) => output.hookSpecificOutput.additionalContext;
const showable = (prompt) => prompt.replaceAll('\n', '\\n').replaceAll('\t', '\\t');

// Each request is sent against variables that name another model for every role, so the line shows the saved word won.
for (const [prompt, saved] of [
    ['plan model fable', { planModel: 'fable' }],
    ['plan model and scoring models fable', { planModel: 'fable', reviewModel: 'fable' }],
    ['Plan model: opus', { planModel: 'opus' }],
    ['set the review model to sonnet', { reviewModel: 'sonnet' }],
    ['Please use the implement model haiku', { implementModel: 'haiku' }],
    ['Please, use the implement model haiku.', { implementModel: 'haiku' }],
    ['plan, review and implement models = opus', { planModel: 'opus', reviewModel: 'opus', implementModel: 'opus' }],
    ['search model is sonnet.', { searchModel: 'sonnet' }],
    ['grader model fable', { reviewModel: 'fable' }],
    ['editor model on haiku', { implementModel: 'haiku' }],
    ['scoring model fable', { reviewModel: 'fable' }],
    ['audit with fable', { auditModel: 'fable' }],
    ['plan with fable', { planModel: 'fable' }],
    ['audit model opus', { auditModel: 'opus' }],
    ['set the audit model to opus', { auditModel: 'opus' }],
    ['plan and audit models fable', { planModel: 'fable', auditModel: 'fable' }],
    ['edit with haiku, then report', { implementModel: 'haiku' }],
    ['Review with opus', { reviewModel: 'opus' }],
    ['plan model opus, review model sonnet', { planModel: 'opus' }],
    ['PLAN   MODEL    FABLE', { planModel: 'fable' }],
    ['plan\tmodel fable', { planModel: 'fable' }],
    ['plan model fable\nand then fix the lint', { planModel: 'fable' }],
    ['plan model fable please', { planModel: 'fable' }],
    ['plan model fable. Then fix the lint', { planModel: 'fable' }],
    ['  plan model fable   ', { planModel: 'fable' }],
    ['plan model fable for good', { planModel: 'fable' }],
    ['plan model fable for good.', { planModel: 'fable' }],
    ['plan model and scoring models opus always', { planModel: 'opus', reviewModel: 'opus' }],
    ['Plan model: fable, from now on', { planModel: 'fable' }],
    ['edit with haiku by default', { implementModel: 'haiku' }],
    ['set the search model to sonnet permanently.', { searchModel: 'sonnet' }],
    ['review model opus for every session', { reviewModel: 'opus' }],
    ['use the plan model haiku in all sessions', { planModel: 'haiku' }],
    ['plan model fable for all sessions', { planModel: 'fable' }],
])
{
    test(`a request that opens with '${showable(prompt)}' is saved in the kit's file and shown by the same request`, (t) =>
    {
        const repo = makeHookRepo(t);
        const model = Object.values(saved)[0];
        const variables = Object.fromEntries(MODEL_VARIABLES.map((variable) => [variable, otherModel(model)]));

        const { status, output } = runHook(repo, promptInput(prompt), variables);

        assert.equal(status, 0);
        assertSavedInFile(repo, saved);
        for (const [setting, value] of Object.entries(saved))
        {
            assert.ok(output.systemMessage.includes(`${LABELS[setting]} ${value}`), output.systemMessage);
            assert.ok(contextOf(output).includes(`${setting}=${value} (${KIT_FILE});`), contextOf(output));
        }
        const names = Object.entries(saved).map(([setting, value]) => `${setting}=${value}`).join(', ');
        assert.ok(contextOf(output).endsWith(` saved: ${names} in ${KIT_FILE};`), contextOf(output));
        assert.equal(output.systemMessage.includes('(this session)'), false);
    });
}

for (const prompt of [
    'plan the model migration',
    "review sonnet's diff",
    'plan model',
    'which plan model is fable?',
    'plan model gpt',
    'plan fable',
    'review model fabled story',
    "edit with sonnet's notes",
    'search with haiku-like brevity',
    'review model sonnet output for errors',
    'search model fable in the repo',
    'the plan model is opus, right?',
    'plan model fable and review model opus',
    'build with sonnet the new feature',
    'search on opus 4 pricing',
    'build on sonnet the new feature',
    'edit model haiku to sonnet in the config',
    'plan model fable foralways',
    'audit with fable?',
    'plan model fable for good measure',
    'plan model fable for goodness sake',
    'plan model opus for this one',
    'make the plan model sonnet for the next step only',
    'edit with haiku for now',
    'Please use the implement model haiku for this run',
    'search model opus for pricing data',
    'review model sonnet for errors',
    'plan model opus.5',
    'plan\tmodel\nfable',
    'plan model\nfable',
    'plan model fable always fails on big diffs',
    'review model opus by default is too slow, why?',
    'plan model fable, permanently broken?',
    'plan model fable for good?\nand then the rest',
    'enable scoring model fable',
    'start scoring model fable',
    'stop scoring models with opus',
])
{
    test(`'${showable(prompt)}' is no model choice: nothing is saved`, (t) =>
    {
        const repo = makeHookRepo(t);

        const { output } = runHook(repo, promptInput(prompt));

        assert.deepEqual(readKitFile(repo), DEFAULT_FILE);
        assert.equal(contextOf(output).includes('saved'), false);
    });
}

test('several roles are saved together: one the hook can save is no partial write when the file cannot take them', (t) =>
{
    const repo = makeHookRepo(t, { [KIT_FILE]: '[1, 2]' });

    const { status, output } = runHook(repo, promptInput('plan model and scoring models fable'));

    assert.equal(status, 0);
    assert.equal(fs.readFileSync(path.join(repo, KIT_FILE), 'utf8'), '[1, 2]');
    assert.match(contextOf(output), / not saved - .*fix or delete it;$/);
});

test("a model choice keeps the file's other keys, and a later choice replaces the earlier one for its role", (t) =>
{
    const repo = makeHookRepo(t, { [KIT_FILE]: { autoRun: 'on', note: 'kept' } });

    runHook(repo, promptInput('plan model fable'));
    runHook(repo, promptInput('plan model opus'));

    // The first choice completed the file, so the audit model holds the plan model it followed then.
    assert.deepEqual(readKitFile(repo), { ...DEFAULT_FILE, autoRun: 'on', note: 'kept', planModel: 'opus', auditModel: 'fable' });
});

test('a saved model holds for the next request, which names no model', (t) =>
{
    const repo = makeHookRepo(t);
    runHook(repo, promptInput('plan model fable'));

    const { output } = runHook(repo, promptInput('fix the lint'), { KIT_PLAN_MODEL: 'haiku' });

    assert.match(output.systemMessage, /\| plan fable \|/);
    assert.ok(contextOf(output).includes(`planModel=fable (${KIT_FILE});`));
    assert.equal(contextOf(output).includes('saved'), false);
});
