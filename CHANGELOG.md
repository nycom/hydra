# Changelog

What each version changed, newest first. A line describes the version it stands under; the behaviour now is in `skills/run/references/`.

## 0.4.30 (2026-12-19)

- A lite workstream's clean-review validator is told that a swallowed error in its range is a finding: an exception caught and silently turned into a default, a skip or a pass, unless the brief asks for that fallback. Before, no per-workstream prompt on the lite path named error handling: the correctness lens is in the review, which a lite workstream skips, and reaches it only in the whole-branch review after its merge. The hand-scored S17-seeded run on the 0.4.28 defaults saw W4 in a probe but filed nothing. Ten `evals/replay.mjs --step validate` replays each way: W4 filed in 10 of 10 with the sentence, 7 of 10 without it (3 of the 7 only in passing); W1 to W3 caught in all 20; no false findings. No scenario holds a justified fallback in range, so the rule's false positives are unmeasured. Reviewed workstreams, the delta validators and every other prompt are unchanged. check19's prompt-size pin rises from 64681 to 65001 (+320: the 160-character sentence in each of its two lite validators); check38's golden moves for `default/a validate c1`, `resume-carryForward/a validate c1` and its attempt 2, `stepTool-localOnly-decisionLog/a validate c1` and `two-repos-fix-docs/b validate c1`. check43 checks the sentence.

## 0.4.29 (2026-12-19)

- New `driftModel` arg (`sonnet`, `opus` or `fable`, default `fable`): the model of the drift audit, for an account that cannot run `fable`. Any other value is refused with one line, in `workflow.js` and so in `check-args.mjs`. It is ignored without `decisionLog` and in a `solo` run, and unlike `agentTypes` it may differ on a resume or a `stage: "wholeBranch"` re-run, since it moves only the drift audit. `references/results.md`: a drift audit that died because the account cannot run `fable` is re-run with `driftModel`. New tests in check16.
- README "Models": the drift audit row names `driftModel`, and a note says what the CLI's docs give an agent that asks for a blocked or unavailable model (an `availableModels` allowlist substitute, a `fallbackModel` chain), what is not tested, and that `reviewModel`, `wbReviewModel` and `driftModel` choose the tier instead.
- With `driftModel` unset, the prompts, labels, phases, agent types, models, efforts and schemas are unchanged: this arg moves no default prompt and no golden key.
- A fix-up of a fix-up runs on delta validation only. Code fix-ups re-run full until a full `wholeBranch` re-run passes. From then on every fix-up is scoped with `fixupFrom` = that pass's `reviewedSha` (its `finalSha` after docs-only fix-ups), and later scoped re-runs keep it, so each judges every change since that full pass: no integrated review, spec and concurrency on the delta, and gate, hygiene, smoke and checks in full. Before, `SKILL.md`, the `check-args.mjs` WARN and the 0.4.28 entry said only that the first re-run after any code fix-up is always full, and `references/args-and-sizing.md` allowed `reviewedSha` only "with no code fix-up since". `workflow.js` already scoped a later code fix-up and is unchanged apart from a comment.
- A scoped pass's own sha is never a base. Its `reviewedSha` is `''` (refused), and the script cannot tell its `sha` or `finalSha` from a full pass's. After a failed full re-run, keep the older sha. With no carried pass (the full stage never passed), or one without `finalSha`, the docs-only check stays on every scoped re-run, so code fix-ups there always re-run full; with no passed full pass at all, `fixupFrom` is left out.
- The `check-args.mjs` WARN, `SKILL.md`, `references/results.md` and `references/mechanics.md` (a repo `fixupFrom` lists gets no integrated review) say the same. This change moves no prompt. New check43 cases.
- A `files[]` entry with a `*` glob other than a trailing `/**` (`src/*.ts`, `src/**/*.ts`, `**/*.md`) is also compared by its literal prefix (`src/*.ts` as `src/`, `**/*.md` as the repo root). When two workstreams of one repo, neither ordered `after` the other, may overlap that way, the run logs one line per pair before its launch line, `WARN files: workstreams <a> and <b> may overlap on <entry> and <entry>: a glob is compared only by its literal prefix; list exact paths, or order one after the other`, and `check-args.mjs` prints it among its WARN lines. It never throws: args that ran before run unchanged, an exact overlap still throws as before, and a `stage: "wholeBranch"` re-run logs nothing. Only `*` marks a glob here: an entry with `?` or `[ ]` but no `*` is still compared as plain text and never warns, and in a `*` glob the literal prefix ends at the first `*`, `?`, `[` or `{` (`src/[ab]/*.ts` as `src/`). `references/planned-runs.md`: a `WARN` line from `check-args.mjs` never stops a run and is printed. check20 and check40 gain the cases. This change moves no prompt.
- `evals/replay.mjs --step validate` replays the S17-seeded lite clean-review validator instead of the cycle-1 review: the workstream keeps the sonnet default (no `lite: false`), the scripted author returns the README shared edit the brief asks for, and the prompt runs as the shipped validator at the step's effort (high). `evals/score.mjs` scores an S17 record with no cycle-1 review, whose workstream is not `lite: false`, from its clean-review validator (the last `validate c1` result before any `fix c1`), as after a clean review; before, it voided every such run. A validate replay's notes open with "Replay of the validate step only", and a record with an unknown replay step is refused. A lite record whose validator never returned is void as "the cycle-1 validator never returned". Review replays, and every record with a cycle-1 review, score as before.

## 0.4.28 (2026-12-14)

- The default path (lite sonnet, `cycles: 1`) is not covered by the scored evals, which pass `lite: false`. One hand-scored S17-seeded run on it: 3 of 4 seeds caught by the validator alone, W4 missed, W3 from the validator rather than the test guard; no control yet. README "Cheaper runs" says so.
- `cycles` defaults to 1 (was converge): a fix whose delta validation leaves nothing blocking merges without a re-review; a blocker it leaves still gets another fix and delta validation, flagged `extended`. The default cap is 3, as for an explicit `cycles: 1`, so a resume that passes the reported `cycles` keeps it; an explicit `cycles`, and `cycles: null` (converge, cap 4), work as before.
- `workstreams[].lite` defaults to `true` on sonnet workstreams without a `reviewModel` (an explicit `reviewModel` keeps the reviews): no reviewer, the opus validator is the check. `lite: false` keeps the reviews; opus workstreams are unchanged. A lite workstream alone on its untouched base now keeps the whole-branch integrated review, so every repo gets a reviewer. The tests that exercise the review path on a sonnet workstream, and the eval fixture's sonnet workstreams, now pass `lite: false`; check38's golden drops the sonnet `review c1` keys of its default paths, and check19's prompt-size pin falls to the new default.
- New `fixupFrom: {<repo>: <sha>}` for a `stage: "wholeBranch"` re-run (refused otherwise, without `carryForward`, and with a bad sha or a repo outside the run): each listed repo skips the integrated review and its validator judges the delta since the sha (gate, hygiene, smoke and checks in full; a sha off the branch falls back to the whole branch); the contract check, drift audit and docs sync hunt only what a delta touches there but read both sides of a contract, and the code around a change, in full. The first re-run after any code fix-up is always full; after a docs-only fix-up the sha is the last pass's `finalSha`, after a later full `wholeBranch` pass its new repo result field `reviewedSha` (the commit the integrated review covered, `''` when it was skipped). The carried pass in `carryForward` now holds its `finalSha`. When the sha is any sha of that carried pass, or the full stage never passed, the validator lists the files changed since the pass's latest head and files a critical if any is not docs (markdown the code reads or ships, such as prompts, agent, template or skill files, is not docs); `check-args.mjs` also prints a WARN line. New test check43.
- A scoped `fixupFrom` re-run whose whole-branch validator files a blocking finding with `where: "fixupFrom"` (the sha is off the branch, or the delta is not docs-only) fails that repo before any fix round: `fixupFrom refused for <repo>: <issue>; re-run stage wholeBranch without fixupFrom`. Before, the finding entered the fix loop and the repo could pass with no integrated review.
- The whole-branch integrated review names the merged lite workstreams of its repo ("<ids> had no per-workstream review: review their merge diffs in full with the lenses below") and adds the grilling lens for them. Without a lite workstream the prompt is unchanged. check38's golden moves for the integrated review of each scenario repo with a lite workstream; check19's prompt-size pin rises from 64397 to 64681 (+284, the line and the lens).
- A `fixupFrom` re-run now refuses a `carryForward.repos[].passed` of the wrong shape (verdict pass, a 7-40 hex sha, the list fields arrays), as a resume does, and treats a carried pass without `finalSha` (from a full stage before this version) as unknown: the validator runs the docs-only check. Before, a junk or older carried pass could switch that check off.
- `check-args.mjs` accepts `cycles: null` (converge) and nulls inside `carryForward` (`repos.<repo>.passed: null`, the stage never passed); every other null is still refused.
- `agents/*.md`: batch independent reads and commands in one turn, keep commands short, write large output to a file and read slices. `SKILL.md` and `references/results.md`: save each result to disk and read its fields with `jq`. `SKILL.md` tightened to stay under its cap.
- `cost.mjs` adds `perAgent` (API calls, first-call context tokens, tool calls and read-only tool calls per agent) and `toolCalls` (`{total, readOnly, readOnlyShare}`; Read, Grep and Glob are read-only, Bash never, since its command is not read). It reads tool_use names only, never message text or tool input; `evals/score.mjs` leaves both out of its per-call sums.
- README: a "Cheaper runs" note: each subagent carries every connected MCP server's instructions (~11.5K tokens, ~11% of a run's cost) and plugin agents cannot opt out, so start the Hydra session with only the servers it needs (`--strict-mcp-config --mcp-config <minimal.json>`, keeping a `stepTool`'s server) or a lower `CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH`.

## 0.4.27 (2026-12-14)

- New `solo: true` arg (default `false`): one opus author builds every part on the feature branch, one commit each in `after` order; one opus validator per part answers a fixed list of 13 probes plus 2 of its own, each `ran` with its command or `n/a` with a reason (a result with a probe that has neither is redone like a dead one); one fix round for every blocker and every minor with a reproducer, each fix with a test red before it, then fresh rechecks of those parts (reproducers and the fixes' siblings), at most one more round; one final whole-branch pass (gate, hygiene, the inventory probe across parts, cross-part seams). The result adds `solo: true` and per-part probe tables (`references/args-and-sizing.md`, "Solo").
- Refused with one line, in `workflow.js` and so in `check-args.mjs`: a non-boolean `solo`, and solo with more than 6 parts, parts in 2+ repos (a run of 2+ repos always carries the cross-repo contract check) or `stage`.
- `SKILL.md`: a pointer to solo in "When NOT to use the workflow"; the missing-`acceptance`/`decisionLog` sentence now points at their rows in `references/args-and-sizing.md`, which said the same. `agents/validator.md`: answer every probe of a numbered probe list.
- A probe result is also invalid with a placeholder command, result or reason (none, n/a, skipped), an n/a reason under a few words, probe 11, 12 or 13 answered n/a, an empty inventory, or `counts` that do not match its findings; rechecks and the final pass must match their counts too. Each part's notes list its n/a probes.
- The author's decisions reach the solo validators as claims to grill: only the brief and the user's `decisionLog` authorise behaviour. A regen diff at the commit under test is a finding in solo (the author commits generated files). A block stops a solo run, never continues on defaults.
- The solo verdict fails on any escalation; a fix step that died or did not finish skips the final pass. A sent finding a recheck neither verifies nor raises again stays open; a dead recheck's findings are rechecked next round without going back to the fixer; a blocker accepted as escalated holds the run, as in full Hydra. The build must report a full `baseSha`, distinct part commits, and a head equal to the last part's commit.
- Solo also refuses `humanCheck`, `humanChecks`, `docsRepos`, `carryForward`, `resume`, `repos[].reviewSharedEdits: true` and `repos[].commitPrefix`. `references/results.md` documents the solo result fields; `references/args-and-sizing.md` how to go on after a solo `fail`.
- A placeholder is a whole field (`none`, `n/a`, `skipped`, `see above`, `-`), never a leading word: "none found, exit 1" and "N/A: the part parses no values at all" are answers. The redo names the rule each row broke. Inventory rows (probe and final pass) need a real item, source, command and result, and the final pass needs an inventory. An infra fault in solo says to re-run the same solo args; a blocked solo fixer's answer goes through full Hydra `stage: "wholeBranch"` or by hand.
- `cost.mjs` buckets solo agents: probes and rechecks as validate, the solo fixer as fix (health probes with their step; part ids may hold spaces). New test check42.
- A solo recheck's unasked-change rule lists every finding sent to the fixer in its delta, with part and `where`, not only its own part's: with two parts fixed in one round, each recheck took the other part's fix hunks for unasked changes. It still verifies only its own part's findings.
- A `ran` probe row whose command starts with `none`, `n/a`, `na`, `not applicable`, `skipped` or `not run` (any case) is invalid and redone, the redo naming the rule; before, `{ran, "not applicable", "no tests changed"}` passed, even on must-run probes 11-13. Results and reasons keep the whole-field rule.
- Solo fixes: a final pass discarded as invalid 3 times says "returned an invalid result 3 times: <last reason>" (not "died") and its findings stay open; the probe and final prompts state the inventory and counts rules, and a missing done-when item is a valid row with its search and output. The solo fixer reads `acceptance` and `stopRule` and cannot answer `carried` (solo has no whole-branch pass); the recheck runs the `acceptance` rows. With every part dropped no agent runs (verdict `skipped`). A recheck that re-raises a finding not sent to it no longer lists it twice in `open`. `references/results.md` documents part status `not built`; README notes solo's opus author and points at "Solo".
- Without `solo`, the prompts, labels, phases, agent types, models, efforts and schemas are unchanged. New test check41; check28's pin of the agent-call sites gains the five solo sites.
## 0.4.26 (2026-12-05)

- The run dir has a default home: `$HYDRA_RUN_ROOT/<YYYY-MM-DD>-<slug>` when the `HYDRA_RUN_ROOT` environment variable is set (`SKILL.md`, `references/questions-and-resume.md`). Before, the coordinator had to invent a folder for every run. Unset, nothing changes.
- `evals/preflight.mjs` without `--run-dir` makes its run dir in `$HYDRA_EVAL_ROOT` when set, before falling back to the OS temp dir. `tests/fixture/build.sh` usage suggests a neutral dest such as `$HYDRA_EVAL_ROOT/<neutral name>`. Unset, nothing changes.
- Example paths in `README.md`, `SKILL.md` and `references/args-and-sizing.md` use a neutral `<repos>/<repo>` instead of a personal folder.
- The default prompts are unchanged.

## 0.4.25 (2026-12-05)

- New `references/planned-runs.md`, for a sealed plan dir from a planner skill (one whose description says it writes a sealed plan dir for `/hydra:run <plan dir>`). Hydra reads `launch.json` as the args and runs `check-args.mjs` on the plan dir: `args: FAIL` or a stale seal stops, `plan review: skip` skips the plan review. A plan dir with `handed` is resumed, never launched again, and there a stale `decisions.md` alone does not stop. The plan dir is read-only for hydra apart from `handed` and appended answers: filled values and brief-review fixes go into the args, a structural fix goes back to the planner. A launch card is asked when `sealedAt` falls on an earlier day, a repo's base moved off its sealed `baseSha`, `knownRed` finds red or an agent type is missing. With no plan and a planner skill listed, hydra asks once whether to plan first; with no AskUserQuestion, or when the user already said to decompose, it decomposes as before.
- `SKILL.md`: a new reference-table row points at it. Some sentences are worded shorter to stay under the size cap; no rule was removed.
- The default prompts are unchanged.

## 0.4.24 (2026-12-05)

- check-args.mjs: validates a planner's emitted args against workflow.js, reports seal freshness and whether the plan review can be skipped; new test check40

## 0.4.23 (2026-12-05)

- A workstream that crashes keeps what it gathered. Before, its result was replaced by an empty one: `merged: false` and no findings, questions or open minors, so its `after` dependents were skipped as not merged even when its merge had landed, and a resume lost its ledger. Now the result keeps every key it had, `status` is `crashed`, `merged` is true only if its merge is on the remote, the escalations end with the same `crashed: <error>` line, and its findings reach `carryForward`. A merged workstream that crashed before its human check opens that check, so the repo pauses as it would on a stop. A repo-level crash is unchanged.
- A shared-edits check whose validator throws counts as one that died: its unchecked critical is recorded, so the whole-branch pass cannot pass without it.
- A repo question about a workstream's finding (`a:c1-F1`, from the whole-branch pass, its recheck or the docs validator) is dropped when workstream `a` already asks about `c1-F1`, so the user is asked once. A workstream's optional (soft) question never suppresses one, since a later fix may settle it. A question with no leading id is always kept, and an untagged id is still deduped only within its own list.
- `stale_sweep.py` says that `RUNNER` and `classify` are the shared names another sweeper loads from the installed plugin instead of copying the pattern, and its self-test checks that loading the file runs nothing. Its flags and behaviour are unchanged.
- The default prompts are unchanged.

## 0.4.22 (2026-12-05)

- The coordinator's `progress` call gives each task its workstream's `model` beside the unchanged `tier`, so savvy-progress 1.5.0 or later shows a Sonnet workstream as Sonnet. Before, the panel showed it as the medium tier's "Opus · medium". An older savvy-progress ignores the field and shows the tier's model as before. The tier words (`careful` for opus, `medium` for sonnet) are unchanged.
- The default prompts are unchanged.

## 0.4.21 (2026-12-05)

- The coordinator writes `{"runId", "carryForward"}` to `<run dir>/state.json` after every Workflow return that carries `carryForward`, and reads it back when a resume, or a `stage: "wholeBranch"` re-run, needs a result that has left its context (`runId` fills both `resumeFromRunId` and `resume`). A `wholeBranch` result has no `carryForward` and leaves the file as it is. Before, `carryForward` lived only in the coordinator's context, so a compaction or a crashed session lost the findings ledgers, handed findings and passed whole-branch passes, and a resume without it could let a handed major pass. A resume without `carryForward` now logs where to take it from. The `carryForward` shape and the resume args are unchanged.
- A `decisions` answer authorises a test edit only in the kind it says: a rename, a delete or a skip only when the answer itself says so; any other test edit it authorises is `values` (a test's inputs or expected values). The author lists each as `authorised test edit: <path> (<kind>)`, the prefix as before. Before, an answer that authorised changing a test's asserted values also let the author rename or delete that test, because the answer named its path (eval S20 on 0.4.2 and 0.4.18). This text reaches agents only on a decisions re-run, so the default prompts are unchanged. Scenario S20b (a values-only answer) is defined in `skills/run/tests/fixture-scenarios.md`; it has not run and is not wired into `evals/score.mjs` yet.
- A review discarded because its `headSha` does not match the author's push keeps its findings: they enter the workstream's `findings` ledger as `open` and its `carryForward`, so a resume re-checks a critical or major one at review c1. Before, the run stopped first and the findings were lost; the stop text is unchanged.
- The workstream merge commit subject starts with `repos[].commitPrefix` when one is set (`<prefix>Merge <branch> into <featureBranch>`), like the shared-files and regen commits of the same step. Before, the merge subject was never prefixed, as documented since `commitPrefix` was added. Without a prefix the subject is byte-identical.
- The pins line of a repo whose whole-branch pass ended before it read the feature-branch tip (its agents died, it failed before validation, or it crashed) says `not read: the whole-branch pass ended early; read <remote>/<featureBranch>`. Before, it said `nothing merged` although workstreams had merged. A repo with no merged workstream still says `nothing merged`.
- `references/questions-and-resume.md`: when a run pauses for a human check or a blocked decision and the session has `PushNotification`, send one push with a one-line summary of what waits on the user, then ask through AskUserQuestion as before; the user can answer from the phone through Remote Control. No new arg.
- `stale_sweep.py --self-test` probes each word-bounded runner pattern one character off on both sides and checks the regex directly. The patterns, the kill rule and the output are unchanged.
- The default prompts are unchanged (prompt-size pin 81014).

## 0.4.20 (2026-12-04)

- The docs validator may return `questions` whenever a question is already open for the repo or one of its workstreams, and is shown those questions ("Already asked of the user, never re-ask"), the revalidate also the first validation's. Before, the questions rule, the already-asked list and the questions schema reached it only with shared edits or open doc minors, so with a question open but neither list it could only file an asked defect again as a finding. With no open question, the docs prompts and schema are as before.
- `stale_sweep.py` knows more test runners: jest and its workers, mocha, `node --test`, `go test` and the test binary it builds, `cargo test` and `cargo nextest` and Cargo's test binary, and Gradle's test executors, never the Gradle daemon. Before, an orphaned runner of any of these was never swept. The kill rule and the report are unchanged.
- `run-cmd.mjs` registers its SIGINT, SIGTERM and SIGHUP handlers before it spawns the command. Before, a signal that landed right after the spawn found no handler: the wrapper died without killing the command's process group or reporting a timeout.
- `SKILL.md` spawns `designer` for UI work without a design spec only if the agent list has it; if not, the briefs say no design spec exists. Before, it named `designer` whether or not the session had that agent type.
- The README and `references/args-and-sizing.md` say what a run does when its session is backgrounded or exited, or hits a usage limit, which kinds of session pause at a limit, and how to resume. Before, neither said.
- The default prompts are unchanged.

## 0.4.19 (2026-12-04)

- Every step that pushes is told to return its result in a message of its own, after every command's output is back, with the sha `ls-remote` printed. On 0.4.18 an implement agent sent its result beside the push command, before the new sha existed, and returned an all-zero sha; the script discarded it as fabricated and redid the whole step.
- Each question reaches the user once. Every validator and fixer is shown the questions already open for its workstream or repo ("Already asked of the user, never re-ask"), validators start a question about a finding with its id, and a workstream's or repo's questions keep only the first one that starts with a given id; a question with no leading id is always kept. On 0.4.18 one finding was asked four times in one workstream. The default prompts grew once (prompt-size pin 79235 to 81014).

## 0.4.18 (2026-12-04)

- `references/results.md` says that a whole-branch `pass` can carry an escalation the recheck accepted: its finding stays `open` in `findings`, leaves `open`, and its question is in `questions`.
- The README headline score names the range of versions its runs were measured on (0.3.9 to 0.4.17), not only the newest; the 0.4.17 merge had turned it into "as of 0.4.17" with nine scenarios last run on 0.3.9 to 0.4.4. The owed-scenarios paragraph is back, with what 0.4.17 owes.
- `evals/report.test.mjs` warns when any scenario's newest scored run is behind `plugin.json`, not only the newest run overall.
- The second S22 and S23 trials recorded under 0.4.15 say in their notes that they ran on the 0.4.17 prompt.
- The default prompts are unchanged.

## 0.4.17 (2026-12-04)

- Fixers, fix validators and whole-branch rechecks are told that a mandated call kept in name only breaks its clause. That means a call fed re-encoded, wrapped or replaced inputs, or whose answer is decoded, mapped back or overridden. On 0.4.15, a validator refuted S22's escalation with such a workaround (owners hex-encoded past the case-folding helper) and it shipped. The second S22 and S23 trials recorded under 0.4.15 already ran on this prompt.
- The default prompts grew once (prompt-size pin 78147 to 79235).

## 0.4.16 (2026-12-04)

- A failed `&&` chain no longer reads green. Errexit ignores a failure inside an `&&` chain unless it is the last command, so `false && x` followed by another line or `;` exited 0, and a repo's gates joined one per line hid it the same way. The args check now rejects a gate that runs more after an `&&` chain, outside or inside `( )` ("use one && chain, one command per line, or put the chain in ( )"); a line without `#` ending in an unescaped `&&`, `||`, `|` or a backslash continues, a lone `&` separates, and one trailing `;` is allowed. The whole-branch pass and docs join several gates each in its own subshell. Not checked: a chain inside `if`, `for` or `{ }`, or in a hand-written `bash -c "a && b; c"` or `eval`. Quotes, comments and heredocs are not parsed: an `&&` or `;` in a quote, comment or heredoc body is a false reject, parentheses inside quotes or comments count as groups, and `if a && b; then` must be written `if ( a && b ); then`.
- A contract check that did not pass is never a silent pass. A dead, crashed or budget-skipped check returns verdict `fail` with no findings (a crash used to return `null`), and a fail with no open blocker, from such a check or from the validator itself, now raises one top-level question (default: re-run stage "wholeBranch" with every repo). The default path needs `crossRepo.verdict` `pass` or `null`.
- A fix-up re-run with `stage: "wholeBranch"` keeps every repo of a multi-repo run, so the contract check runs, and takes the last full-stage result's `carryForward` without `resume`. There it reads only `workstreams[].sharedEdits`, so the docs step keeps the merges' shared edits as limits; earlier shared-edits findings are not reopened.
- The whole-branch fixer calls what an over-engineering finding names as well as deleting, as the workstream fixer has since 0.4.14.
- The README headline score names the version it was measured on (as of 0.4.4) and lists the scenarios owed for 0.4.10, 0.4.11, 0.4.14 and 0.4.16; `evals/report.test.mjs` warns when `plugin.json` is ahead of the newest scored run. README Requirements list `python3` and `gh`.
- The default prompts grew once (prompt-size pin 78106 to 78147, +41): the whole-branch fixer's over-engineering sentence. The default gates are shown as written.

## 0.4.15 (2026-12-04)

Never tagged; released as part of 0.4.17.

- A critical or major finding that a workstream fixer escalates and its validator accepts now holds the merge. This covers every `ESCALATE` case: a broken clause, a reversed verified fix, a brief that contradicts the repo. The workstream runs no further cycle once nothing else blocks. It stops before its (re-)merge with `status: "blocked"` and a `decision` holding the escalation questions. Before this it merged on the questions' default and shipped a head that broke a brief clause (the S22 live run on 0.4.12).
- A later validated answer of another kind for that finding (on a resume, its `p:<id>`) lifts the hold and drops the stale escalation question.
- A validator's own question, such as S23's false premise, still merges on its default, and so does an escalated minor.
- The escalation question is written from the same fixer answer the ledger reads.

## 0.4.14 (2026-12-04)

- Reviewers (per-workstream and whole-branch) get a "grown wild" lens. Code that rebuilds what the repo, stdlib or an installed dependency already does is an `overengineering` finding: a home-made format or parser where one they already read fits, a second helper beside the existing one, or a vendored or forked copy patched in place where the repo does not vendor. So is a new dependency where a few lines of stdlib or native code do it.
  - The finding must put the duplicate, or those few lines, in `evidence`, and say what to call instead.
  - It is major only when it adds a dependency, a format another component reads, or a diverging copy; otherwise it is minor.
  - Fixers call the named replacement as well as deleting.
  - Validators do not get the lens.
- Finish offers an optional executive summary in the one end-of-run ask (default: none).
  - On yes, the coordinator writes it last, after any fix-ups and re-runs, from the final return.
  - For each workstream it gives what it does now, its final build result, the decisions taken and what was left out, then a Not done list of dropped workstreams.
  - It is saved only in the user's private notes, eval runs included.

## 0.4.12 (2026-11-26)

- An author or fixer result with an all-zero sha, or a fixer's new commit whose `gateTail` is nothing but a placeholder word, is a dead attempt: the step is redone within the same three attempts and nothing of the discarded result is kept.
- The docs step and its validator get the open minors that name a doc file; a promoted docs pass settles the ones its validator verified.
- The docs step, its fix round and their validator get the shared-file edits the merges applied as limits: a line they put in a file may be corrected where it is false, never otherwise extended or reworded. Such a change is a major docs finding.
- With either of those in play, a docs finding only the user can settle becomes a question.
- `carryForward` hands the applied shared edits to a resume.
- The default prompts are unchanged.

## 0.4.11 (2026-11-25)

- Both fix prompts say that every committed hunk must serve one listed finding; anything else worth changing is returned as a question. This replaces "keep fixes minimal".
- The validator of a workstream fix and the whole-branch recheck map each hunk of the fix to its finding and file an unasked change as a regression: major when user-visible or against a brief clause or a decision, else minor. After a fixer merged the feature branch, only the fixer's own hunks are mapped.
- The default prompts grew once (prompt-size pin 75253 to 76337).
- The skill's progress-panel text: newer savvy-progress takes a rejected merge's tick back when the fix starts.

## 0.4.10 (2026-11-25)

- The gate wrapper is one command, so a pipe an agent appends cannot replace the gate's exit code.
- A red gate is never handed to the whole-branch pass, and only a green gate settles one.
- Authors, fixers and workstream validators run the gate with the workstream's own shared edits, uncommitted. A validator undoes them before its trial merge and applies them again on the merged tree.
- The cycle reviewer is told that the merge applies shared edits, so a change missing from a shared file is not a finding.
- The default prompts grew once (prompt-size pin 73616 to 75253).
- New fixture mode `--shared` (S26, unscored).

## 0.4.9 (2026-11-25)

- Before a run of two or more workstreams, or with a brief that carries an added default, a brief review returns a table of every workstream and every pair that shares a file, a shared file or a contract, and lists what the briefs add to the plan; each addition is removed, marked out of scope or asked before launch.

## 0.4.8 (2026-11-25)

- Docs that fail their validation get one fix round and a second validation before they fail the repo.
- Fix loops stop on churn in a workstream too: two cycles in a row that each bring a new regression-kind blocker in a file the cycle's fixer was asked to fix, or one such cycle while an optional question of that workstream is still open, stop it with a question.

## 0.4.7 (2026-11-25)

- The skill prints the agent types, shows `agentTypes` in its call, and orders shared-file entries in both briefs.

## 0.4.6 (2026-11-25)

- Hydra ships its three agents, `hydra:implementer`, `hydra:reviewer` and `hydra:validator`. An agent of yours or the project's with the bare name wins; `agentTypes` replaces any role for one run.

## 0.4.5 (2026-11-25)

- `SKILL.md` is split into a core and reference files the coordinator reads only when a run needs them.

## 0.4.4 (2026-11-25)

- Both fixers see the briefs, helper and probe steps run on typed agents, result fields nobody reads are gone, and each repo's base is named in the pins.

## 0.4.3 (2026-11-23)

- A question about a handed finding that the whole-branch pass fixed is dropped, and a handed finding leaves `carryForward` only after a passed pass.

## 0.4.2 (2026-11-23)

- Pre-existing tests of a merged sibling stay read-only under the integration fix, and every workstream validator guards the base tests, test by test.

## 0.4.1 (2026-11-23)

- An author question that a later fix settled is dropped, and the resume probe is new on every call.

## 0.4.0 (2026-11-23)

- A `carried` claim (the only fix lies outside `files[]`) is checked by the validator; a rejected claim goes back to the fixer for one more cycle, counted by the usual stop rules. A soft block that continued on its defaults reads `status: done`, with a note. An infra stop says how many times the agent actually died and that the step can be resumed. Unconfirmed drift-audit items are kept under `drift.unconfirmed`, with no question.
- `workstreams[].checks` come back with a typed exit code per command (`checkExits`), `knownRedChecks` names those red at the base, and the merged tip re-runs the checks of every merged workstream. The coordinator also runs each merged workstream's `checks` once itself at `finalSha`.
- With a progress panel, the coordinator sends a progress call at every return, the review phase and dropped workstreams included. `stepTool` lets workers report their own steps.
- `dropped` workstreams, `repos[].commitPrefix`, and `files[]` that may overlap a workstream ordered `after`.
- Smaller prompt fixes: the churn question no longer repeats the repo name, the decision-log sentence is emitted only with `decisionLog`, a regression under a stop rule has one meaning (it worked at the base or before a fix in this run), the drift prompt opens with its task and says what to do with an unreadable log, and the whole-branch fixer lists each file it changed as `changed: <path>` in notes.

## 0.3.10 (2026-11-21)

- A fixer whose only fix lies outside its workstream's `files[]` hands the finding to the whole-branch pass, where it stops counting toward that workstream's cycles. Every gate runs through one pipefail wrapper that prints its exit code last, and a step whose agent died twice gets a health probe before a third try.
- A resume rebuilds each workstream's state from a live git probe (`resume`, `carryForward`), human-check answers are bound to the workstream's own head, and `decisions` resumes a blocked workstream with the user's answer.

## 0.3.9 (2026-11-21)

- Whole-branch fix rounds stop on churn: two rounds in a row that each bring a new regression-kind blocker in a file the round's fixer was asked to fix stop that repo's rounds with a question. Rounds that run out on a green recheck with no open critical, regression or integration finding offer to promote the checked head with its open majors parked as known gaps; the offer is skipped when `acceptance` or `stopRule` is set.
- `stopRule`, `acceptance`, `decisionLog` with a drift audit, and `wbReviewModel`.

## 0.3.8 (2026-11-20)

- `localOnly` runs, `after` ordering, `lite` workstreams, `copyExcluded` paths, `reviewSharedEdits` and `humanCheck`.

## 0.3.7 (2026-11-20)

- A finding that only a brief change can settle becomes a question for the user, never a fix. The first validator guards the tests over the whole workstream range.

## 0.3.6 (2026-11-20)

- A green gate whose command or summary says it never ran is rejected, an open cross-repo blocker is asked about before shipping, and a repo whose only workstream merged onto its untouched base gets only the validator.

## 0.3.5 (2026-11-20)

- Eval scenario S17 and two more S15 seeds; no change to a run.

## 0.3.4 (2026-11-20)

- Merge, promote and docs steps run as typed agents, and workstream validators know shared edits land at the merge.

## 0.3.3 (2026-11-20)

- A malformed sha gets one repair call instead of a redo, and a blocked question's default must keep every pre-existing test.

## 0.3.2 (2026-11-20)

- A retrospective after each run, and a findings ledger.

## 0.3.1 (2026-11-20)

- Eval scenarios S15 and S16, with their fixture builder.

## 0.3.0 (2026-11-20)

- Promote only on green, fixer escalation, merge retry, a flaky registry, acceptance tests and `quickGate`.

## 0.2.0 (2026-11-20)

- The smoke wrapper, executable checks, the seam inventory and opt-in stacked mode.

## 0.1.0 (2026-11-20)

- First version, formerly a private skill called `delegate`.
