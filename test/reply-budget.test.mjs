// bin/reply-budget.mjs: the reminder line of each rule in the list and the size of Claude's last reply, from plain text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reminderContextOf, reminderOf, replyCheckOf } from '../bin/reply-budget.mjs';

const COMMUNICATION_FILE = '.claude/rules/communication.md';
const CLEANUP_FILE = '.claude/rules/cleanup.md';
const RULE = '# Rule\n\n- Length: something.\n- Each request carries this reminder: at most 900 characters. Lead with 3 sentences.\n- Other.\n';
const transcript = (...entries) => entries.map((entry) => JSON.stringify(entry)).join('\n');
const typed = (text) => ({ type: 'user', origin: { kind: 'human' }, message: { content: text } });
const notification = (text) => ({ type: 'user', origin: { kind: 'task-notification' }, message: { content: text } });
const answer = (text) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const toolCall = () => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }] } });
const toolResult = () => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } });
const queued = (prompt, origin) => ({ type: 'attachment', attachment: { type: 'queued_command', prompt, ...(origin === undefined ? {} : { origin: { kind: origin } }) } });
const noteOf = (text) => replyCheckOf(text).note;
const LONG_PROSE = 'word '.repeat(200).trim();
const FOUR_SENTENCES = 'One two three. Four five six. Seven eight nine. Ten eleven twelve.';

test('takes the reminder from the line that opens with the marker, without the marker', () =>
{
    assert.equal(reminderOf(RULE), 'at most 900 characters. Lead with 3 sentences.');
});

test('a rule with no reminder line, or an empty one, gives no reminder', () =>
{
    assert.equal(reminderOf('# Rule\n- Length: something.\n'), null);
    assert.equal(reminderOf('- Each request carries this reminder:   \n'), null);
});

test("turns a ';' in the reminder into a ',' so the status line's note keeps its end if the two texts are joined", () =>
{
    assert.equal(reminderOf('- Each request carries this reminder: short; clear\n'), 'short, clear');
});

test('a short last reply gets no note', () =>
{
    assert.equal(noteOf(transcript(typed('fix it'), answer('(high confidence) Done.'))), null);
});

test('a last reply over 900 characters of prose gets a note with its size', () =>
{
    const note = noteOf(transcript(typed('fix it'), answer(LONG_PROSE)));

    assert.match(note, /^Last reply: 999 characters of prose, lead sentences: 1 - over the limit\. Make this one fit\./);
});

test('a short last reply with a fourth prose sentence gets a note', () =>
{
    assert.match(noteOf(transcript(typed('fix it'), answer(FOUR_SENTENCES))), /characters of prose, lead sentences: 4 - over the limit/);
});

test('bullets, code blocks, tables and inline code do not count as lead prose', () =>
{
    const reply = `Done here now.\n\n\`\`\`text\n${LONG_PROSE}\n\`\`\`\n| a | ${LONG_PROSE} |\n- One two three. Four five six.\n- Seven eight nine. Ten eleven twelve.`;

    assert.equal(noteOf(transcript(typed('fix it'), answer(reply))), null);
});

test('a close with a Checks: line is outside the limit', () =>
{
    assert.equal(noteOf(transcript(typed('fix it'), answer(`${LONG_PROSE}\nChecks: npm test - pass`))), null);
});

test("a reply to a request that said 'in detail' is lifted, even after a notification nobody typed", () =>
{
    assert.equal(noteOf(transcript(typed('explain it in detail'), notification('<task-notification> done'), answer(LONG_PROSE))), null);
});

test('only the last reply counts, and a cut first line from the tail read is skipped', () =>
{
    const text = `{"type":"assist${transcript(typed('a'), answer(LONG_PROSE), typed('b'), answer('(high confidence) Short.'))}`;

    assert.equal(noteOf(text), null);
});

test('the context joins the head, the reminder and the note, and holds no ;', () =>
{
    const context = reminderContextOf({ [COMMUNICATION_FILE]: RULE }, 'Last reply: 999 characters of prose, lead sentences: 1 - over the limit. Make this one fit.');

    assert.match(context, /^Reply limits \(\.claude\/rules\/communication\.md\): at most 900 characters\. Lead with 3 sentences\. Last reply: 999/);
    assert.ok(!context.includes(';'), context);
});

test('no reminder line means no context, even with a note', () =>
{
    assert.equal(reminderContextOf({ [COMMUNICATION_FILE]: '# Rule\n', [CLEANUP_FILE]: '' }, 'a note'), null);
});

test('a context with no note is the head and the reminder alone', () =>
{
    assert.equal(reminderContextOf({ [COMMUNICATION_FILE]: RULE }, null), 'Reply limits (.claude/rules/communication.md): at most 900 characters. Lead with 3 sentences.');
});

test("the context holds each present rule's line in list order, and only the communication line takes the note", () =>
{
    const rules = { [CLEANUP_FILE]: '- Each request carries this reminder: clean up.\n', [COMMUNICATION_FILE]: RULE };

    assert.equal(reminderContextOf(rules, 'a note'), [
        'Reply limits (.claude/rules/communication.md): at most 900 characters. Lead with 3 sentences. a note',
        'Cleanup (.claude/rules/cleanup.md): clean up.',
    ].join('\n'));
});

test('a rule with no text or no reminder line adds no line, and no note goes to the cleanup line', () =>
{
    const rules = { [CLEANUP_FILE]: '- Each request carries this reminder: clean up.\n', [COMMUNICATION_FILE]: '' };

    assert.equal(reminderContextOf(rules, 'a note'), 'Cleanup (.claude/rules/cleanup.md): clean up.');
    assert.equal(reminderContextOf({}, 'a note'), null);
});

test('a reminder line longer than the shown limit is cut with the cut mark, so the context stays small', () =>
{
    const context = reminderContextOf({ [COMMUNICATION_FILE]: `- Each request carries this reminder: ${'x'.repeat(20000)}\n` }, null);

    assert.ok(context.endsWith(`${'x'.repeat(400)}...`), context.slice(-40));
    assert.ok(context.length < 1000, `${context.length}`);
});

test('the check reports that it found the typed request, and gives no note without one', () =>
{
    assert.deepEqual(replyCheckOf(transcript(typed('fix it'), answer(LONG_PROSE))).requestFound, true);
    assert.deepEqual(replyCheckOf(transcript(answer(LONG_PROSE))), { requestFound: false, note: null });
});

test('a typed request that sits after the last reply is no request for it', () =>
{
    assert.deepEqual(replyCheckOf(transcript(answer(LONG_PROSE), typed('next'))), { requestFound: false, note: null });
});

test("'plugin details' is no lift: the word boundaries keep 'in detail' to the phrase", () =>
{
    assert.match(noteOf(transcript(typed('show the plugin details'), answer(LONG_PROSE))), /^Last reply: 999/);
    assert.equal(noteOf(transcript(typed('explain it in detail'), answer(LONG_PROSE))), null);
});

test('prose length counts code points, so emoji do not count twice', () =>
{
    const emoji = '\u{1F600} '.repeat(400).trim();

    assert.equal(noteOf(transcript(typed('fix it'), answer(emoji))), null);
});

test('an indented line that wraps a bullet is part of the bullet, not lead prose', () =>
{
    const reply = 'One two three.\n- A bullet that wraps\n  Four five six.\n  Seven eight nine.\n  Ten eleven twelve.';

    assert.equal(noteOf(transcript(typed('fix it'), answer(reply))), null);
});

test('a blank line ends the bullet, so the indented prose after it counts as lead prose', () =>
{
    const reply = 'One two three.\n- A bullet\n\n  Four five six. Seven eight nine. Ten eleven twelve.';

    assert.match(noteOf(transcript(typed('fix it'), answer(reply))), /lead sentences: 4 - over/);
});

test("'1)' numbered items are bullets", () =>
{
    const reply = 'One two three.\n1) Four five six. Seven eight nine.\n2) Ten eleven twelve. Ten eleven twelve.';

    assert.equal(noteOf(transcript(typed('fix it'), answer(reply))), null);
});

test('a text before a tool call is interim: the turn is running and the text gets no note', () =>
{
    assert.deepEqual(replyCheckOf(transcript(typed('fix it'), answer(LONG_PROSE), toolCall())), { requestFound: true, note: null });
    assert.deepEqual(replyCheckOf(transcript(typed('fix it'), answer(LONG_PROSE), toolCall(), toolResult())), { requestFound: true, note: null });
});

test('a text and a tool call in one entry is interim too', () =>
{
    const both = { type: 'assistant', message: { content: [{ type: 'text', text: LONG_PROSE }, { type: 'tool_use', id: 't1', name: 'Bash', input: {} }] } };

    assert.equal(noteOf(transcript(typed('fix it'), both)), null);
});

test('the final text after the tool calls is the reply that gets the note', () =>
{
    assert.match(noteOf(transcript(typed('fix it'), answer('Looking now.'), toolCall(), toolResult(), answer(LONG_PROSE))), /^Last reply: 999/);
});

test("a queued_command from a human is the typed request, with its origin inside 'attachment'", () =>
{
    assert.equal(noteOf(transcript(typed('fix it'), queued('explain it in detail', 'human'), answer(LONG_PROSE))), null);
    assert.match(noteOf(transcript(typed('explain it in detail'), queued('and now?', 'human'), answer(LONG_PROSE))), /^Last reply: 999/);
});

test("a queued_command of kind 'task-notification' is not typed, so the earlier lift holds", () =>
{
    assert.equal(noteOf(transcript(typed('explain it in detail'), queued('ok', 'task-notification'), answer(LONG_PROSE))), null);
});

test('a queued_command with no origin is read like a user turn with none', () =>
{
    assert.match(noteOf(transcript(typed('explain it in detail'), queued('and now?'), answer(LONG_PROSE))), /^Last reply: 999/);
    assert.equal(noteOf(transcript(typed('explain it in detail'), queued('<task-notification> done'), answer(LONG_PROSE))), null);
});

// Fake text in the shape and length of two audited replies whose excess was field lines (562 and 459 characters).
const AUDITED_PROGRESS = [
    'The widget parser now reads both date formats and the sample suite is green again.',
    'Progress: parser change landed in the module, sample suite rerun twice, no new warnings seen.',
    'Result: the widget export keeps its old order, and the new column is the last one in each row.',
    'Leftovers: the old fixture file is still in the tree, since another test reads it.',
    'Deferred by you: the rename of the export helper, which you held back until the next release.',
    'Cleanup: removed the scratch folder this run made, left the cache and the lock folders in place for the next run.',
].join('\n');
const AUDITED_SHORT = [
    'The retry loop now stops after three tries and logs each failure once.',
    'Result: the loop ends on the third failure, so a dead host no longer stalls the run.',
    'Progress: unit tests added for the limit, the log line and the reset after a success.',
    'Leftovers: the old retry flag is still read by one script, which a later change will move over to the new limit.',
    'Cleanup: removed the scratch folder this run created, and stopped the test server it started in the run.',
].join('\n');
const LEAD = 'The build is green. The tests pass now. Lint is clean too.';
const replyNote = (reply) => noteOf(transcript(typed('fix it'), answer(reply)));

test('the audited 562- and 459-character replies whose excess is field lines get no note', () =>
{
    assert.equal(AUDITED_PROGRESS.length, 562);
    assert.equal(AUDITED_SHORT.length, 459);
    assert.equal(replyNote(AUDITED_PROGRESS), null);
    assert.equal(replyNote(AUDITED_SHORT), null);
});

test('a 950-character reply of plain prose still gets the note, a field line beside it or not', () =>
{
    const plain = `${'word '.repeat(189)}end.`;

    assert.equal(plain.length, 949);
    assert.match(replyNote(plain), /^Last reply: 949 characters/);
    assert.match(replyNote(`${plain}\nResult: it works fine now.`), /^Last reply: 949 characters/);
});

test("a colon ends no sentence: a 4-sentence lead with a 'Label: text' sentence counts 4, not 5", () =>
{
    assert.match(replyNote('Cause is known: a bad path. The fix is small. The test is added. The docs are fresh.'), /lead sentences: 4 - over/);
    assert.equal(replyNote('Result is here: it works fine now. Cause is known: a bad path.'), null);
});

test('every label form is a field line, and its wrapped lines go with it', () =>
{
    const forms = ['Result: ', '- Progress: ', '* Leftovers: ', '+ Cleanup: ', '1. Result: ', '2) Progress: ', '**Result**: ',
        '__Result:__ ', '**Deferred by you:** ', '- **Leftovers**: ', 'result: ', 'CLEANUP: ', 'Checks : '];
    for (const form of forms) assert.equal(replyNote(`${LEAD}\n${form}${'a'.repeat(1000)}. Two more here.`), null, form);
    assert.equal(replyNote(`${LEAD}\nResult: ${'a'.repeat(500)}\n  a wrapped line of ${'b'.repeat(500)}`), null);
});

test('a label inside a line, or a near label, is no field line, so its prose still counts', () =>
{
    for (const line of [`The Result: ${'a'.repeat(1000)}`, `See Cleanup: ${'a'.repeat(1000)}`, `Results: ${'a'.repeat(1000)}`])
    {
        assert.match(replyNote(`${LEAD}\n${line}`), /^Last reply/, line);
    }
});

test("'**Cleanup:**' alone on its line takes the bullets right after it, up to a blank or a plain line", () =>
{
    const bullets = Array.from({ length: 3 }, (_, index) => `- item ${index} ${'a'.repeat(300)}`).join('\n');

    assert.equal(replyNote(`${LEAD}\n**Cleanup:**\n${bullets}`), null);
    assert.equal(replyNote(`${LEAD}\nCleanup:\n${bullets.replace(/^/gm, '  ')}`), null);
    assert.match(replyNote(`${LEAD}\n**Cleanup:**\n${bullets}\n\n- ${'b'.repeat(900)}`), /^Last reply/);
    assert.match(replyNote(`${LEAD}\nCleanup:\n- one\nA plain line follows.\n- ${'b'.repeat(900)}`), /^Last reply/);
    assert.match(replyNote(`${LEAD}\nNotes:\n${bullets}`), /^Last reply/);
});

test('a Checks line inside a code block does not lift the reply', () =>
{
    assert.match(replyNote(`${LONG_PROSE}\n\`\`\`\nChecks: lint passed\n\`\`\``), /^Last reply/);
    assert.equal(replyNote(`${LONG_PROSE}\nChecks: lint passed\n\`\`\`\ncode\n\`\`\``), null);
});
