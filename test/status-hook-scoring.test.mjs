// bin/status-hook.mjs: the scoring summary on the user's line and in Claude's values, and the saved words that set the
// scoring loop - 'scoring until level', 'scoring until 95', 'scoring 4 rounds', 'stall after 5' and their kin.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_FILE, KIT_FILE, assertSavedInFile, makeHookRepo, promptInput, readKitFile, runHook } from './support.mjs';

const contextOf = (output) => output.hookSpecificOutput.additionalContext;
const showable = (prompt) => prompt.replaceAll('\n', '\\n');
const LABEL = 'kit status (.claude/kit/status-hook.mjs):';
const MODELS_LINE = 'plan opus | audit opus | review opus | implement sonnet | search haiku';

for (const [label, file, summary] of [
    ['rounds mode shows the pass score and the rounds', { passScore: 85, scoringRounds: 5, scoringStall: 2 }, 'scoring 85 rounds 5'],
    ['level mode shows the pass score and the stall count', { scoringEnd: 'level', passScore: 95, scoringRounds: 5, scoringStall: 4 }, 'scoring 95 level 4'],
    ['scoring off shows only that, in either mode', { scoring: 'off', scoringEnd: 'level' }, 'scoring off'],
    ['scoring off in rounds mode shows only that', { scoring: 'off' }, 'scoring off'],
])
{
    test(`the summary: ${label}, in the user's line and in Claude's values`, (t) =>
    {
        const repo = makeHookRepo(t, { [KIT_FILE]: file });

        const { output } = runHook(repo, promptInput());

        assert.equal(output.systemMessage, `kit: auto-run off | ${summary} | ${MODELS_LINE}`);
        assert.ok(contextOf(output).startsWith(`${LABEL} ${summary}; autoRun=off (`), contextOf(output));
        assert.equal(contextOf(output).split('\n').length, 1);
        assert.equal(output.systemMessage.split('\n').length, 1);
    });
}

test("Claude's values name every key with its origin, in the fixed order, after the summary", (t) =>
{
    const repo = makeHookRepo(t, { [KIT_FILE]: { scoringEnd: 'level', scoringStall: 6 } });

    const { output } = runHook(repo, promptInput());

    const names = [...contextOf(output).matchAll(/ (\w+)=/g)].map(([, name]) => name);
    assert.deepEqual(names, ['autoRun', 'scoring', 'passScore', 'scoringEnd', 'scoringRounds', 'scoringStall', 'planModel', 'auditModel', 'reviewModel', 'implementModel', 'searchModel']);
    assert.ok(contextOf(output).includes(`scoringEnd=level (${KIT_FILE}); scoringRounds=3 (${KIT_FILE}); scoringStall=6 (${KIT_FILE});`), contextOf(output));
});

test('a count with an unusable value in the file falls to the default and the summary shows the default', (t) =>
{
    const repo = makeHookRepo(t, { [KIT_FILE]: { scoringRounds: 99 } });

    const { output } = runHook(repo, promptInput());

    assert.match(output.systemMessage, /\| scoring 90 rounds 3 \|/);
    assert.ok(contextOf(output).includes(`scoringRounds=3 (default - scoringRounds=99 in ${KIT_FILE} is not a whole number from 1 to 10);`), contextOf(output));
});

// Each form is sent against a file that holds the opposite, so the saved word is what the line shows.
for (const [prompt, saved, summary, note] of [
    ['scoring until level', { scoringEnd: 'level' }, 'scoring 90 level 3', 'scoringEnd=level'],
    ['Grade until level', { scoringEnd: 'level' }, 'scoring 90 level 3', 'scoringEnd=level'],
    ['grading until level.', { scoringEnd: 'level' }, 'scoring 90 level 3', 'scoringEnd=level'],
    ['the scoring until level', { scoringEnd: 'level' }, 'scoring 90 level 3', 'scoringEnd=level'],
    ['Please, scoring until level', { scoringEnd: 'level' }, 'scoring 90 level 3', 'scoringEnd=level'],
    ['scoring until level please', { scoringEnd: 'level' }, 'scoring 90 level 3', 'scoringEnd=level'],
    ['scoring until level for good', { scoringEnd: 'level' }, 'scoring 90 level 3', 'scoringEnd=level'],
    ['scoring until level\nthen fix the lint', { scoringEnd: 'level' }, 'scoring 90 level 3', 'scoringEnd=level'],
    ['scoring until 95', { scoringEnd: 'level', passScore: 95 }, 'scoring 95 level 3', 'scoringEnd=level, passScore=95'],
    ['grade until 100.', { scoringEnd: 'level', passScore: 100 }, 'scoring 100 level 3', 'scoringEnd=level, passScore=100'],
    ['grading until 1', { scoringEnd: 'level', passScore: 1 }, 'scoring 1 level 3', 'scoringEnd=level, passScore=1'],
    ['scoring by rounds', { scoringEnd: 'rounds' }, 'scoring 90 rounds 3', 'scoringEnd=rounds'],
    ['scoring until rounds', { scoringEnd: 'rounds' }, 'scoring 90 rounds 3', 'scoringEnd=rounds'],
    ['Grade by rounds, from now on', { scoringEnd: 'rounds' }, 'scoring 90 rounds 3', 'scoringEnd=rounds'],
    ['scoring 4 rounds', { scoringEnd: 'rounds', scoringRounds: 4 }, 'scoring 90 rounds 4', 'scoringEnd=rounds, scoringRounds=4'],
    ['grade 10 rounds', { scoringEnd: 'rounds', scoringRounds: 10 }, 'scoring 90 rounds 10', 'scoringEnd=rounds, scoringRounds=10'],
    ['grading 1 round', { scoringEnd: 'rounds', scoringRounds: 1 }, 'scoring 90 rounds 1', 'scoringEnd=rounds, scoringRounds=1'],
    ['scoring rounds 5', { scoringEnd: 'rounds', scoringRounds: 5 }, 'scoring 90 rounds 5', 'scoringEnd=rounds, scoringRounds=5'],
    ['stall after 5', { scoringStall: 5 }, 'scoring 90 rounds 3', 'scoringStall=5'],
    ['Stall after 2 always', { scoringStall: 2 }, 'scoring 90 rounds 3', 'scoringStall=2'],
    ['scoring stall 4', { scoringStall: 4 }, 'scoring 90 rounds 3', 'scoringStall=4'],
    ['scoring stall 10.', { scoringStall: 10 }, 'scoring 90 rounds 3', 'scoringStall=10'],
])
{
    test(`a request that opens with '${showable(prompt)}' is saved in the kit's file and shown by the same request`, (t) =>
    {
        const repo = makeHookRepo(t);

        const { status, output } = runHook(repo, promptInput(prompt));

        assert.equal(status, 0);
        assertSavedInFile(repo, saved);
        assert.equal(output.systemMessage, `kit: auto-run off | ${summary} | ${MODELS_LINE}`);
        assert.ok(contextOf(output).endsWith(` saved: ${note} in ${KIT_FILE};`), contextOf(output));
        assert.ok(contextOf(output).startsWith(`${LABEL} ${summary}; `), contextOf(output));
    });
}

test('a saved scoring end keeps the pass score and the counts the file holds', (t) =>
{
    const repo = makeHookRepo(t, { [KIT_FILE]: { passScore: 80, scoringRounds: 6, scoringStall: 2 } });

    runHook(repo, promptInput('scoring until level'));

    assert.deepEqual(readKitFile(repo), { ...DEFAULT_FILE, passScore: 80, scoringRounds: 6, scoringStall: 2, scoringEnd: 'level' });
});

// A number out of range saves nothing, all or none, and the note says why.
for (const [prompt, setting, shown, reason] of [
    ['scoring until 0', 'passScore', '"0"', 'a whole number from 1 to 100'],
    ['scoring until 101', 'passScore', '"101"', 'a whole number from 1 to 100'],
    ['scoring 0 rounds', 'scoringRounds', '"0"', 'a whole number from 1 to 10'],
    ['scoring 11 rounds', 'scoringRounds', '"11"', 'a whole number from 1 to 10'],
    ['scoring rounds 11', 'scoringRounds', '"11"', 'a whole number from 1 to 10'],
    ['stall after 0', 'scoringStall', '"0"', 'a whole number from 1 to 10'],
    ['stall after 11', 'scoringStall', '"11"', 'a whole number from 1 to 10'],
    ['scoring stall 11', 'scoringStall', '"11"', 'a whole number from 1 to 10'],
])
{
    test(`'${prompt}' is out of range: nothing is saved and the note says why`, (t) =>
    {
        const repo = makeHookRepo(t);

        const { status, output, stderr } = runHook(repo, promptInput(prompt));

        assert.equal(status, 0);
        assert.deepEqual(readKitFile(repo), DEFAULT_FILE);
        assert.ok(contextOf(output).endsWith(` not saved - ${setting}=${shown} is not ${reason};`), contextOf(output));
        assert.equal(contextOf(output).includes('saved:'), false);
        assert.match(stderr, /claude-kit status hook:/);
        assert.match(output.systemMessage, /\| scoring 90 rounds 3 \|/);
    });
}

// A question, a sentence that only starts that way and the retired auto-approve words save nothing.
for (const prompt of [
    'scoring until level?',
    'why scoring until 95?',
    'scoring until 95, right?',
    'stall after 3?',
    'scoring 4 rounds?',
    'scoring until levels',
    'scoring until level of detail is fine',
    'scoring until 95 percent of the files',
    'scoring until 95.5',
    'scoring until 9a',
    'scoring until the plan is good',
    'scoring by rounds of review',
    'scoring 4 roundsabout',
    'scoring 4 rounds of review',
    'scoring rounds 4 of them',
    'scoring rounds',
    'scoring stall 4 times',
    'scoring stall',
    'stall after 5 tries',
    'stall after five',
    'stall afterwards 5',
    'the stall after 3',
    'we saw a stall after 3 rounds',
    'scoring until level.md',
    'scoring until\nlevel',
    'rescoring until level',
    'scoring until 95?\nplease',
    'auto approve on',
    'approve the plans yourself',
    'Approve the plans yourself, please.',
    'enable auto-approve',
])
{
    test(`'${showable(prompt)}' is no scoring setting: nothing is saved`, (t) =>
    {
        const repo = makeHookRepo(t);

        const { output } = runHook(repo, promptInput(prompt));

        assert.deepEqual(readKitFile(repo), DEFAULT_FILE);
        assert.equal(contextOf(output).includes('saved'), false);
    });
}

test("'scoring off' and the model forms still save, beside the new forms", (t) =>
{
    const off = makeHookRepo(t);
    const model = makeHookRepo(t);

    const offOutput = runHook(off, promptInput('scoring off')).output;
    const modelOutput = runHook(model, promptInput('review model fable')).output;

    assertSavedInFile(off, { scoring: 'off' });
    assert.equal(offOutput.systemMessage, `kit: auto-run off | scoring off | ${MODELS_LINE}`);
    assertSavedInFile(model, { reviewModel: 'fable' });
    assert.match(modelOutput.systemMessage, /\| review fable \|/);
});

test('the scoring words never save a model, and the grading verbs still choose one', (t) =>
{
    const repo = makeHookRepo(t);

    runHook(repo, promptInput('grade with fable'));

    assertSavedInFile(repo, { reviewModel: 'fable' });
    assert.equal(readKitFile(repo).scoringEnd, 'rounds');
});
