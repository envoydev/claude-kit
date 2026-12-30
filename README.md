# claude-kit

The Claude Code rules, skills and settings that envoydev's plugin repos share - [alfred-code](https://github.com/envoydev/alfred-code),
[alfred-mods](https://github.com/envoydev/alfred-mods) and [alfred-tools](https://github.com/envoydev/alfred-tools) -
kept once here and copied into each repo's `.claude/` by a sync script.

It is maintainer tooling: nothing here ships to the people who install the plugins. The plugin catalog itself lives in
[plugins-marketplaces](https://github.com/envoydev/plugins-marketplaces).

## What is shared

| Path | What it is |
|---|---|
| `shared/rules/` | `auto-run`, `cleanup`, `commits`, `communication`, `execution` (a template), `javascript`, `typescript`, `rust`, `plan-approval`, `project-structure` (a template), `refining-plans`, `skill-authoring`, `superpowers-location`, `update-command`, `windows-vm` |
| `shared/skills/` | `auto-run`, `javascript`, `typescript`, `rust`, `ts-js-testing`, `npm`, `markdown-style`, `code-comments`, `plugin-packaging`, `project-structure` (a template), `refining-plans`, `skill-authoring`, `solve-task` (a template), `ts-convert`, the ten `repo-audit-<kind>` audits and `repo-audit-plugin`, which holds the flow they run through and runs them together |
| `shared/agents/` | templates, each one's model a kit default: `audit-planner` (reads, scores and writes an audit's edit plan), `audit-editor` (applies that plan and decides nothing), `plan-grader` (grades a spec or plan against the `refining-plans` rubric; that skill does not dispatch it yet - it still uses a general-purpose reviewer until the two are compared) |
| `shared/defaults.json` | the kit's own value for a template key - `plan_model` (opus), `review_model` (opus), `implement_model` (sonnet), the model each agent file is written with - template slots, snake_case like every `repo.json` key, not settings keys. A project changes a seat's model in its settings (below), not here |
| `shared/settings.base.json` | the secret-file deny list, the allow list (`Bash(node .claude/kit/plan-time.mjs *)`, so the kit's own script runs with no prompt), the plugins every repo enables, `autoCompactWindow`, the `attribution` block that keeps Claude Code's own trailer, PR line and session link out of commits and PRs, and the two kit hooks, status and agent-reminders - merged into each repo's `.claude/settings.json`, the repo's own hooks kept |
| `shared/mcp.json` | the MCP servers every repo gets (`context7`) - merged into each repo's `.mcp.json` by name, the repo's own servers kept; the file is machine-local and git-ignored, so each machine runs the sync |
| `shared/retired.json` | the plugins, allow rules (`allowRules`) and MCP servers the kit shared once and dropped - the merges only add, so each sync takes these out of every repo's settings and `.mcp.json` - and the scripts under `.claude/kit/` it shipped once and dropped (`kitFiles`), which each sync removes; to drop a shared plugin, delete it from `settings.base.json` and name it here |

A shared file ending in `.tmpl` is a template: it lands without the suffix, each `{{key}}` filled from the repo's own
`.claude/kit/repo.json` (a string, or an array of lines). That is how `solve-task` and `execution.md` stay one flow
while each repo names its own checks, commit rule and sibling scope, and how `project-structure` keeps one code shape -
an entry that only wires, a folder per feature, pure logic, one effects file, constants and types in files of their
own - while each repo's `structure_map` says where that shape lands in its folders and `structure_paths` which files
attach the rule that loads it. A key that neither the repo nor
`shared/defaults.json` defines stops its sync before anything is written. The lock holds the filled file's hash, so a local edit fails `kit:check` as any other does.

An audit is typed (`/repo-audit-skills`, `-rules`, ...) and runs through the flow in `repo-audit-plugin`. `/repo-audit-plugin` runs every
kind the repo has targets for, `/repo-audit-plugin exclude tools, usage` every kind but those, and
`/repo-audit-plugin skills, hooks` only those - one kind at a time, `code` last in its wave, after `hooks`, or side by side where the request says `parallel` - and, unlike the ten, it can also be started by asking in chat
('run all the audits'). In each audit the planner agent reads,
scores and writes an edit plan with the exact text of every change, `refining-plans` grades that plan unless plan grading
is off, the plan is approved before anything is edited - by the user, or by the run where `autoRun` is on - the
editor agent applies the plan, and the planner verifies. Every run opens on its size and its models and closes on
a scorecard - the grades before the edits against the grades after them - and then on a self-review: what the
audit's own instructions got wrong in this run, ranked by what it cost, each with the edit that would have prevented
it. The self-review runs only in this repo, the audit skills' home, where those edits become a plan of their own;
a plugin repo's run skips it. An audit plan is graded twice at most in `rounds` mode (the stall stop replaces the cap in `level` mode): under the pass
score after its last grade, it waits for the user, or the run approves it marked where `autoRun` is on. So the
judgment runs on the stronger model and the edits on the cheaper one, whatever model the session is on.

The `repo-audit-*` skills are one generic copy each. What they audit in a repo comes from that repo's `repo.json`
`audit` map, one entry per kind (`skills`, `commands`, `agents`, `rules`, `agent-md`, `hooks`, `tools`, `code`,
`system`, `usage`):
`roots` (the paths audited), `checks` (the commands that are its mechanical gate) and `notes` (its own registries,
graders and catalogs, one sentence each). A kind with no entry is reported as nothing to audit. The `code` entry
takes one key more, `keep_js`: a list of `{ "path": "<glob>", "reason": "<one line>" }` naming the JavaScript that
stays JavaScript under `// @ts-check` - code a runtime outside the repo loads, such as this kit's `bin/*.mjs`,
which every repo runs from its `.claude/kit/`.

An audit of `skills`, `commands`, `agents`, `rules` or `code` reads only the items that are new, changed since they were
last graded on this machine, were graded below the target, or were graded more than 30 days ago (`max_age_days` in
the entry changes the number); the rest are carried with their grade, and `full`
after the command audits every item again. An entry may add `scope_with`: paths every item's grade rests on besides
its own files - a change to one of them audits every item, and an entry under a root that the list names is no item.
`hooks` is scoped only where its entry has the list. A change to an audit skill's `references/rubric.md` or
`references/currency.md` audits every item of its kind again; a change to its other text carries the grades and
says so. The first audit of a kind on a machine is always a full one.

`/repo-audit-code` audits a repo's own working code - structure, correctness, language and style, comments, tests,
consistency - against the shared `project-structure`, `javascript`, `typescript`, `code-comments` and
`ts-js-testing` skills and the repo's own `structure_map`. Before it reads anything it converts the repo's
JavaScript to TypeScript with `ts-convert`: one seat plans the conversion, then one seat at a time converts a
batch, and a batch is committed only when the whole-repo typecheck and its tests pass.
`/repo-audit-code no-convert` audits the tree as it stands. `ts-convert` also runs alone - 'convert this repo
to TypeScript' - and keeps its plan and its progress under `docs/superpowers/convert/<date>/`. An item with no code file is listed
beside the scorecard as not scored.

`copies.json` at the root is this repo's registry of text kept on purpose in more than one file - a rule and its skill,
a rule and each repo's `AGENTS.md`: each entry names the owner, every copy and the marker phrases each keeps, so an
audit reads a registered copy as deliberate and a reworded one shows. `node .claude/kit/check.mjs` reads it here and
fails when a site lacks one of its markers; a line wrap inside a marker counts as a space.

This repo takes the same files into its own `.claude/`, so a session here loads the rules and skills it shares. Those
copies are git-ignored - `shared/` is their one home - so a fresh clone runs `npm run sync` once to get them, and an
edit goes into `shared/`, never into the copy. Only `.claude/settings.json`, `.claude/kit/repo.json` (this repo's
own template values) and `.claude/kit/settings.json` (its saved kit settings, always complete) are tracked.

Each repo keeps its own `AGENTS.md`, its `repo-*` rules and skills, `plugin-handling.md` and `repo.json`: they name
that repo's layout, commands and release path.

## Settings a project can change

Eleven values - the pass score, five models, two switches and three scoring-loop keys - live in the kit's own file, `.claude/kit/settings.json`,
which the chat writes: say 'plan model fable' or 'stop scoring' and it is saved there until it is changed. The file always
holds all eleven names (the owner's ruling, 2026-11-21: 'All the data must be present inside .claude/kit/settings.json'). The status
hook (`.claude/kit/status-hook.mjs`, a `UserPromptSubmit` hook) shows them with every request - one line for the
user, the same values with their sources for Claude - so neither a new session nor a compacted one has to remember
them. `node .claude/kit/settings.mjs` prints them on demand.

```text
kit: auto-run off | scoring 90 rounds 3 | plan opus | audit opus | review opus | implement sonnet | search haiku
```

The second part is the scoring summary: `scoring <passScore> rounds <scoringRounds>` in `rounds` mode, `scoring <passScore> level <scoringStall>` in `level` mode, `scoring off` while scoring is off. Claude's values carry it too, inside the same `kit status` line.

| Name | Variable | What it sets | Where the file lacks it |
|---|---|---|---|
| `passScore` | `KIT_PASS_SCORE` | the score `refining-plans` grades a spec or plan to, a whole number from 1 to 100 | 90 |
| `planModel` | `KIT_PLAN_MODEL` | the model that writes plans: the plan step of `solve-task`, and the `audit-planner` agent where no `auditModel` is set | the `audit-planner` agent's own (opus) |
| `auditModel` | `KIT_AUDIT_MODEL` | the model of the `audit-planner` agent alone, so an audit can plan on another model than everyday plans | the `planModel` |
| `reviewModel` | `KIT_REVIEW_MODEL` | the model that reviews: the `refining-plans` reviewer, the review step of `solve-task` | the `plan-grader` agent's own (opus) |
| `implementModel` | `KIT_IMPLEMENT_MODEL` | the model that implements: the `audit-editor` agent, the build step of `solve-task` | the `audit-editor` agent's own (sonnet) |
| `searchModel` | `KIT_SEARCH_MODEL` | the model that searches the code for the other three in `solve-task` - where a thing is, what calls it - and reports paths and lines | haiku |
| `scoring` | `KIT_SCORING` | whether specs and plans are graded, `on` or `off` | on |
| `autoRun` | `KIT_AUTO_RUN` | whether a session runs in auto-run from its first ask, `on` or `off`; with it on the run also approves every spec, design and plan itself, below the pass score too, marked | off |
| `scoringEnd` | none | how the `refining-plans` loop ends: `rounds`, after `scoringRounds` graded rounds or an early stop, or `level`, re-grading until the draft reaches `passScore` | `rounds` |
| `scoringRounds` | none | in `rounds` mode, the most graded rounds, round 0 counted; a whole number from 1 to 10 | 3 |
| `scoringStall` | none | in `level` mode, the graded rounds in a row with no progress that stop the loop (progress is fewer open BLOCKERs or MATERIALs than any earlier round, or a total that beats a best under the pass score; a clean draft whose ceiling is under the pass score makes none); a whole number from 1 to 10 | 3 |

A complete file, the names a user set first and the rest after them in the fixed order (the five models, the pass score, scoring, auto-run, `scoringEnd`, `scoringRounds`, `scoringStall`):

```json
{
  "planModel": "fable",
  "reviewModel": "fable",
  "passScore": 95,
  "autoRun": "on",
  "auditModel": "fable",
  "implementModel": "sonnet",
  "searchModel": "haiku",
  "scoring": "on",
  "scoringEnd": "level",
  "scoringRounds": 3,
  "scoringStall": 3
}
```

- The names are camelCase (the user's ruling, 2026-12-13). A file from an earlier version holds snake_case names and an approval switch: the reader takes the new name, else the old one, and a file that holds both takes the new one. The sync, and every save, rename each old name in place, keeping its value and its place, and remove the retired approval key; the sync reports each. `node .claude/kit/settings.mjs set <old name> <value>` still works and prints the new name first. Approval has no setting any more: `autoRun` on means the run approves every draft (the user's ruling, 2026-12-13), and 'approve the plans yourself' saves nothing. The `KIT_*` variables keep their names.
- `node .claude/kit/scoring-next.mjs <scores file> --ceiling <c> --closable <p>` is what the `refining-plans` loop runs after each saved round. It reads the draft's scores file and the settings above and prints one line - `revise`, `pass`, `pass-with-fixes` or `stopped <reason> <ask|approve-marked|rule-blocker>` - so the model never counts rounds or stalls itself. `scoring-decide.mjs`, beside it, holds the pure decision. Both ship to each repo's `.claude/kit/`.
- `.claude/kit/settings.json` is committed with the repo, so a value never has to go into a Claude Code settings file
  that may hold a key or a token. `node .claude/kit/settings.mjs set planModel fable` writes one name and `unset
  planModel` drops the choice: the name goes back to its default - the agent file's model or the fixed default - kept in its
  place, and from then on it no longer follows its source: a later change of an agent file's model does not reach a
  completed file (the audit model included). Every write holds all eleven names.
- Who completes the file: each `set`, `unset` and chat save; the status hook, once, on a request that finds the file absent
  or a name missing; and the sync, for each repo it serves. None of them reads a `KIT_*` variable: a variable never reaches the file, so one in a
  personal settings file cannot become a value every clone runs on. A name is added after the names the file holds,
  with its default; a value the file holds is never changed, and a complete file is never rewritten. A file that is not a
  JSON object is never rewritten by any of them: the hook says nothing, a save fails with 'fix or delete it' and the sync
  names it as kept. A model no agent file names (`none`) cannot be stored and stays out until one does.
- What the user sets in chat is saved there and holds in every session until it is changed (the user's ruling,
  2026-11-16, which replaced the per-session switches of 2026-11-15). A request whose first line is only
  words to switch a mode - 'stop scoring', 'turn on scoring', 'enable auto run', 'turn auto run off' - to set the
  scoring loop - 'scoring until level', 'scoring until 95', 'scoring by rounds', 'scoring 4 rounds', 'stall after 3' -
  or to name a
  role's model - 'plan model fable', 'plan model and scoring models fable', 'edit with haiku' - is saved by the hook
  itself, and Claude's values for that request say `saved: planModel=fable in .claude/kit/settings.json`, or why it
  was not saved. A count out of range saves nothing and the note says why. Said any other way - inside a longer sentence, as a question - the hook saves nothing and Claude
  runs the `set` command. The hook never blocks a request: when it fails, it says
  so in the debug log and the request goes through.
- A value is the kit's file, else the `KIT_*` variable from the `env` block of a Claude Code settings file, else the
  default. Since the file always holds all eleven names, a variable applies only to a session whose file lacks the name, until
  the next request or write completes it; with a complete file a variable has no effect, and the origin on the status
  line reads `.claude/kit/settings.json` for every name. To change a value, run `node .claude/kit/settings.mjs set <name> <value>` or edit the file; a variable set
  later changes nothing for a name the file holds. A value the script cannot use falls back to the next source, and its
  line says why. The audit model is the plan model's value only while the file lacks it: once completed, it holds that
  value and no longer follows a later change of the plan model.
- The file is read with every request, so a change counts at once in every open session of the repo.
- Because the file is committed, everyone who works in a clone runs with its values, `autoRun` and
  `scoring` included (the user's choice, 2026-11-16). The variables keep the older rule, for a file that lacks the name: `KIT_SCORING` and `KIT_AUTO_RUN`
  count only from a file that is not committed - `.claude/settings.local.json` or `~/.claude/settings.json` - and the
  script ignores one in `.claude/settings.json`. The other six variables may go in any settings file; the sync
  leaves a repo's `env` block alone.
- The pass score and scoring govern the grade of a spec or a plan, an audit's edit plan included. An audit's own
  score of each file, and its grade A bar, belong to the audit skill and are never switched off.
- A model is `sonnet`, `opus`, `haiku` or `fable`. The five models are what a step is dispatched on, not what the
  chat session runs on: a session cannot change its own model. A step whose model is the session's own runs there;
  any other goes to an agent with that model, and the closing report names the model each step actually ran on.
- Claude Code applies a new or changed variable to sessions that are already open, but a deleted one stays set in
  them until they restart. That matters only for a file that lacks the name: once the file is complete it outranks every
  variable, so a stale one changes nothing.
- A value meant for one run only - 'grade this one to 95' - goes into that run's `run.md`, not into the file, so a
  compaction keeps it and the next run does not inherit it.

## Files alfred-mods reads

- `refining-plans` writes `<root>/scores/<slug>.json` and `solve-task` writes `<root>/plans/<slug>.json`. The root
  is the folder the `"alfred-mods".plansFolder` setting picks - `.claude/session-inspector` for `"default"`,
  `.alfred/alfred-mods` for `".alfred"`, `.alfred-mods` for `".alfred-mods"` - read from the project's
  `.claude/settings.local.json`, then its `.claude/settings.json`, then the user settings, and `.alfred-mods` where
  none gives a valid value; `refining-plans` holds the rule. Their shapes are
  the ones in the alfred-mods README ('Plan and score files').
- Each repo the kit serves ignores `.alfred-mods/` by a line in its `.gitignore`. That root sits outside `.claude/`,
  where every write is a protected path that prompts or is denied; a project that picks `default` takes those
  prompts. `/alfred-mods:update` adds the ignore line for `.alfred/alfred-mods/`.

The `kit status` line that the status hook (`bin/status-hook.mjs`) adds to each request has this shape: the marker
`kit status (` and the head end `):`, then the scoring summary and a `;` (`scoring 90 rounds 3;`), then items of the shape `name=value (source);` with no blank in a value and no
`;` in a source, then an optional note that starts `saved:` or `not saved -`. alfred-mods no longer parses it: since
its cf456bd it reads the values from `.claude/kit/settings.json`. The reminder lines of the rules in its list
(`Reply limits (` for the communication rule, `Cleanup (` for the cleanup rule) come from their own hook,
`bin/agent-reminders.mjs`, and hold no `;`, so a reader that joins the two hooks' texts still finds where the note ends.

## Use

The repos sit beside this one (`../alfred-code`, `../alfred-mods`, `../alfred-tools`).

```bash
npm run check   # what a sync would change here and in each repo, nothing written; exit 1 on a difference
                # (a repo's settings file that does not parse counts: exit 1 until it is fixed)
npm run sync    # write the shared files, .claude/kit/lock.json and the kit's scripts here and into each repo
```

Then commit the change in each repo. In a repo, `npm run kit:check` fails when a managed file was edited there - the
fix is to change it here and sync again, so the repos never drift apart. It fails too when a `CLAUDE.md`,
`.claude/CLAUDE.md` or `CLAUDE.local.md` sits beside the repo's `AGENTS.md`: Claude Code reads `AGENTS.md` only while
none of the three exists, and says nothing when one switches it off.

The kit's scripts also include `.claude/kit/prove-plan.mjs`: `node .claude/kit/prove-plan.mjs <plan>` replays an audit
plan's edits from its `Baseline` revision, writes the expected files beside the plan and exits 1 unless every edit
applied; with `--check` it writes nothing and compares the replay with the files already there.
`.claude/kit/audit-scope.mjs` keeps, under `docs/superpowers/audits/state/`, each audited item's grade beside the
hashes of its files: `scope` tells an audit which items to read, and `record` saves the grades once they are final.
`.claude/kit/plan-time.mjs` writes the `## Time` section of a plan document or a run's ledger from the plan file, for the
`solve-task` skill: `node .claude/kit/plan-time.mjs <plan.json> <document.md> [--change '<what>'] [--waited <stepId>]`.

`npm test` runs the tests of the scripts under `bin/` - the sync, the check, the settings, the status and agent-reminders hooks, the plan
prover, the plan-time script and the audit scope - against throwaway kits and repos in temp folders. They use Node's own test runner, start no Claude session and
cost nothing.

Requires Node 22.18 or newer (the sync script is TypeScript run by Node's type stripping); no dependencies.

## Changing a shared file

1. Edit it under `shared/`, commit here. A repo-specific line goes into a `{{key}}` and each repo's `repo.json`.
2. `npm run sync`, then commit in each repo (`chore(kit): sync claude-kit@<sha>`).

A file removed from `shared/` is removed from each repo on the next sync while it still matches its lock entry; one
edited in a repo is kept and named.
