// bin/settings.mjs, run where it lives in a synced repo: .claude/kit/settings.mjs - printing the values from the variables.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AGENTS, agentFile, makeSettingsRepo, printSettings } from './support.mjs';

test('with no variable set it prints the defaults and the model each agent file names', (t) =>
{
    const { status, lines } = printSettings(makeSettingsRepo(t));

    assert.equal(status, 0);
    assert.deepEqual(lines, {
        passScore: '90 (default)',
        planModel: "opus (the audit-planner agent's own)",
        auditModel: 'opus (planModel)',
        reviewModel: "opus (the plan-grader agent's own)",
        implementModel: "sonnet (the audit-editor agent's own)",
        searchModel: 'haiku (default)',
        scoring: 'on (default)',
        autoRun: 'off (default)',
        scoringEnd: 'rounds (default)',
        scoringRounds: '3 (default)',
        scoringStall: '3 (default)',
    });
});

test('each variable replaces its default and is named as the source', (t) =>
{
    const { lines } = printSettings(makeSettingsRepo(t), {
        KIT_PASS_SCORE: '95',
        KIT_PLAN_MODEL: 'fable',
        KIT_AUDIT_MODEL: 'haiku',
        KIT_REVIEW_MODEL: 'opus',
        KIT_IMPLEMENT_MODEL: 'haiku',
        KIT_SEARCH_MODEL: 'sonnet',
        KIT_SCORING: 'off',
        KIT_AUTO_RUN: 'on',
    });

    assert.deepEqual(lines, {
        passScore: '95 (KIT_PASS_SCORE)',
        planModel: 'fable (KIT_PLAN_MODEL)',
        auditModel: 'haiku (KIT_AUDIT_MODEL)',
        reviewModel: 'opus (KIT_REVIEW_MODEL)',
        implementModel: 'haiku (KIT_IMPLEMENT_MODEL)',
        searchModel: 'sonnet (KIT_SEARCH_MODEL)',
        scoring: 'off (KIT_SCORING)',
        autoRun: 'on (KIT_AUTO_RUN)',
        scoringEnd: 'rounds (default)',
        scoringRounds: '3 (default)',
        scoringStall: '3 (default)',
    });
});

for (const passScore of ['1', '100'])
{
    test(`a pass score of ${passScore} is inside the range and is used`, (t) =>
    {
        const { lines } = printSettings(makeSettingsRepo(t), { KIT_PASS_SCORE: passScore });

        assert.equal(lines.passScore, `${passScore} (KIT_PASS_SCORE)`);
    });
}

for (const passScore of ['0', '101', '9.5', '-5', 'ninety'])
{
    test(`a pass score of '${passScore}' falls back to 90 and the line says why`, (t) =>
    {
        const { status, lines } = printSettings(makeSettingsRepo(t), { KIT_PASS_SCORE: passScore });

        assert.equal(status, 0);
        assert.equal(lines.passScore, `90 (default - KIT_PASS_SCORE='${passScore}' is not a whole number from 1 to 100)`);
    });
}

test("a model a dispatch cannot take falls back to the agent's own and the line says why", (t) =>
{
    const { lines } = printSettings(makeSettingsRepo(t), { KIT_IMPLEMENT_MODEL: 'claude-sonnet-5-5' });

    assert.equal(
        lines.implementModel,
        "sonnet (the audit-editor agent's own - KIT_IMPLEMENT_MODEL='claude-sonnet-5-5' is not one of sonnet, opus, haiku, fable)",
    );
});

test('a search model a dispatch cannot take falls back to haiku, the one role with no agent file', (t) =>
{
    const { lines } = printSettings(makeSettingsRepo(t), { KIT_SEARCH_MODEL: 'claude-haiku-5-5' });

    assert.equal(lines.searchModel, "haiku (default - KIT_SEARCH_MODEL='claude-haiku-5-5' is not one of sonnet, opus, haiku, fable)");
});

test("the audit model is the plan model's value until it is set, and its origin says so", (t) =>
{
    const fromAgent = printSettings(makeSettingsRepo(t)).lines;
    const fromVariable = printSettings(makeSettingsRepo(t), { KIT_PLAN_MODEL: 'fable' }).lines;

    assert.equal(fromAgent.auditModel, 'opus (planModel)');
    assert.equal(fromVariable.auditModel, 'fable (planModel)');
});

test('KIT_AUDIT_MODEL sets the audit model alone and leaves the plan model as it was', (t) =>
{
    const { lines } = printSettings(makeSettingsRepo(t), { KIT_AUDIT_MODEL: 'haiku' });

    assert.equal(lines.auditModel, 'haiku (KIT_AUDIT_MODEL)');
    assert.equal(lines.planModel, "opus (the audit-planner agent's own)");
});

test('an audit model a dispatch cannot take falls to the plan model and the line says why', (t) =>
{
    const { lines } = printSettings(makeSettingsRepo(t), { KIT_AUDIT_MODEL: 'gpt', KIT_PLAN_MODEL: 'fable' });

    assert.equal(lines.auditModel, "fable (planModel - KIT_AUDIT_MODEL='gpt' is not one of sonnet, opus, haiku, fable)");
});

test('a blank value counts as not set, so blanking a variable returns an open session to the default', (t) =>
{
    const { lines } = printSettings(makeSettingsRepo(t), { KIT_PASS_SCORE: '', KIT_REVIEW_MODEL: '  ', KIT_AUTO_RUN: '' });

    assert.equal(lines.passScore, '90 (default)');
    assert.equal(lines.reviewModel, "opus (the plan-grader agent's own)");
    assert.equal(lines.autoRun, 'off (default)');
});

test('a seat whose agent file is missing prints none, so the dispatch passes no model', (t) =>
{
    const { lines } = printSettings(makeSettingsRepo(t, { '.claude/agents/audit-planner.md': agentFile('opus') }));

    assert.equal(lines.implementModel, 'none (.claude/agents/audit-editor.md names no model - pass no model)');
    assert.equal(lines.planModel, "opus (the audit-planner agent's own)");
});

test('a switch set back to its own default is accepted, so it can be turned off without deleting the line', (t) =>
{
    const { lines } = printSettings(makeSettingsRepo(t), { KIT_AUTO_RUN: 'off', KIT_SCORING: 'on' });

    assert.equal(lines.autoRun, 'off (KIT_AUTO_RUN)');
    assert.equal(lines.scoring, 'on (KIT_SCORING)');
});

test("a switch value that is neither on nor off keeps the safeguard and the line says why", (t) =>
{
    const { lines } = printSettings(makeSettingsRepo(t), { KIT_AUTO_RUN: 'true', KIT_SCORING: 'no' });

    assert.equal(lines.autoRun, "off (default - KIT_AUTO_RUN='true' is neither 'on' nor 'off')");
    assert.equal(lines.scoring, "on (default - KIT_SCORING='no' is neither 'on' nor 'off')");
});

test('a switch found in the committed settings file is ignored, while a pass score there is used', (t) =>
{
    const repo = makeSettingsRepo(t, {
        ...AGENTS,
        '.claude/settings.json': { env: { KIT_AUTO_RUN: 'on', KIT_SCORING: 'off', KIT_PASS_SCORE: '97' } },
    });

    const { lines } = printSettings(repo, { KIT_AUTO_RUN: 'on', KIT_SCORING: 'off', KIT_PASS_SCORE: '97' });

    assert.equal(lines.autoRun, 'off (default - KIT_AUTO_RUN in .claude/settings.json is ignored: set it in .claude/settings.local.json)');
    assert.equal(lines.scoring, 'on (default - KIT_SCORING in .claude/settings.json is ignored: set it in .claude/settings.local.json)');
    assert.equal(lines.passScore, '97 (KIT_PASS_SCORE)');
});

test('a committed settings file that is not valid JSON does not stop the script', (t) =>
{
    const repo = makeSettingsRepo(t, { ...AGENTS, '.claude/settings.json': '{ not json' });

    const { status, lines } = printSettings(repo, { KIT_AUTO_RUN: 'on' });

    assert.equal(status, 0);
    assert.equal(lines.autoRun, 'on (KIT_AUTO_RUN)');
});
