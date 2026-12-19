# Optional args and sizing

Read before launching, when you set one of these args or need a size, cost or time
estimate. The call itself and the args nearly every run sets are in SKILL.md; each
arg here goes at the level its name or the example shows.

```
  args: {
    stopRule: "wrong output for a listed case, lost user data, a crash", // optional; the wrong actions, as one string
    acceptance: "<run dir>/cases.md",       // optional; absolute path to the approved case table
    decisionLog: "<run dir>/decisions.md",  // optional; absolute path; binding for every agent, turns on the drift audit
    wbReviewModel: "opus",           // optional; sonnet | opus | fable; integrated whole-branch review only
    driftModel: "opus",              // optional; sonnet | opus | fable; the drift audit only, default fable
    workstreams: [
      { id: "api-auth", …
        checks: ["npm run e2e:login"], // optional; extra commands run under a 540 s cap, red = critical
        quickGate: "npm run test:unit", // optional; author/fixer pre-push gate and reviewer probes; validators, merge, whole-branch and docs keep the full gate
        humanCheck: "open the login page preview; the error banner is red", // optional; after this merges, its repo's whole-branch pass waits for the user's answer
      },
      { id: "api-docs-cli", …
        lite: false,                 // optional; default true on sonnet without reviewModel (implement + one validator, no reviews); false keeps the reviews
      }
    ],
    repos: [
      { repo: "<repos>/api", …
        smoke: "env -i PATH=$PATH ./scripts/boot-local.sh --h2",
        smokeTimeout: 300,           // optional; seconds, default 540
        copyExcluded: ["tests/preview.spec.ts"], // optional; git-excluded files copied into every agent worktree
        reviewSharedEdits: true }    // optional; gate + validator on each merge's shared-file commits
    ]
  }
```

| arg | default | meaning |
|---|---|---|
| `wbRounds` | `2` | whole-branch fix rounds, each pushed to a side branch `<featureBranch>--wbfix<round>` and promoted onto the feature branch only after a passing recheck; `0` = no fix rounds (findings returned unfixed; the repo verdict is `fail` while any is critical or major); pair with `docsRepos: []` for a review-only pass (a failing repo skips docs regardless) |
| `stopRule` | none | non-empty string naming the wrong actions. A blocker is a regression vs the base or one of these; a miss the base also has is a known gap and minor. It reshapes the severity text for every reviewer and validator, and fixers decline known gaps. It applies run-wide (every workstream, the shared-edits check, docs validate): in a mixed run, name "an unmet brief criterion" in the rule, or split the run |
| `acceptance` | none | absolute path to the approved case table. Validators run each row this change touches black-box at their sha; reviewers block only on a broken row or a regression vs the base, and a failing row blocks even when the base fails it. Security, data loss and a red gate stay critical. A missing file is a critical finding from validators and `blocked` for authors and fixers; reviewers get no missing-file instruction |
| `decisionLog` | none | absolute path to the log of the user's answers; binding for every agent through the hard rules (a missing file is critical, or `blocked` (or `ok=false` with notes) for any agent that pushes). Setting it also turns on the drift audit: one read-only `fable` agent after the repos are final, skipped when nothing shipped, during a `humanCheck` pause or an `incomplete` repo, or when the token reserve is short. Result `drift: {verdict: pass\|drift\|failed\|died\|skipped, items: [{repo, where, change}], sections, notes}` (`failed` = the agent could not read the log or a repo; its items are kept under `drift.unconfirmed`, never questions); each item becomes a revert-by-default question, and a `died`, `failed` or reserve-`skipped` audit adds one question whose default re-runs `stage: "wholeBranch"` to audit drift |
| `driftModel` | `fable` | `sonnet`, `opus` or `fable`: the model of the drift audit, for an account that cannot run `fable`. Ignored without `decisionLog` and in a `solo` run; any other value throws (`driftModel must be sonnet\|opus\|fable`). Its prompt, label, phase and agent type are unchanged. Unlike `agentTypes` it may change on a resume or a `stage: "wholeBranch"` re-run, since it moves only the drift audit: after a `died` audit on an account without `fable`, re-run `stage: "wholeBranch"` with it |
| `wbReviewModel` | repo's highest `reviewModel` | `sonnet`, `opus` or `fable`; overrides only the integrated whole-branch review model, not the workstream reviews |
| `agentTypes` | none | an object that replaces the agent type of a role: `{implementer, reviewer, validator}`, each optional, each an agent type name as the Agent tool lists it (`hydra:validator`, `my-reviewer`). Unset: the bare role names. Prompts and models are unchanged. Keep it the same on every resume |
| `fixupFrom` | none | `stage: "wholeBranch"` only, and only with `carryForward` (else the args check throws): `{<repo>: <sha>}`. One rule picks the sha, from that repo's last full pass that passed (the full stage's carried pass, or a later `wholeBranch` re-run that ran the repo in full, so its `reviewedSha` is not `''`, and returned repo `verdict` `pass`): code fix-ups re-run full until such a `wholeBranch` re-run has passed; when every fix-up since that pass is docs-only, name its `finalSha`; after any other fix-up, a fix-up of a fix-up included, its `reviewedSha` (the head its integrated review covered; its own fix rounds were rechecked). Later scoped re-runs keep that sha, so each judges every change since that full pass on delta validation only, however long the chain. Never name a scoped pass's own sha: its `reviewedSha` is `''`, which the args check refuses, and the script never sees a `wholeBranch` result, so it would take that pass's `sha` or `finalSha` for a full pass's and skip the docs-only check, even after a scoped pass that failed. After a failed full re-run, keep the older sha; with no passed full pass at all, leave `fixupFrom` out. That repo's pass skips the integrated review and its validator judges spec, tests' integrity and concurrency on the delta `<sha>..<featureBranch>` only (gate, hygiene, smoke and checks still run in full; a sha off the branch makes it judge the whole branch and file a critical). When the sha is any sha of the full stage's carried pass (`carryForward.repos.<repo>.passed`: its `reviewedSha`, `sha` or `finalSha`), or that stage never passed, no later full pass is known: the validator lists the files changed since that pass's latest head (`finalSha`, else `sha`; so its own fix rounds never count) and files a critical (`where: "fixupFrom"`) if any is not docs (`*.md`, `docs/**`, `README*`, `CHANGELOG*`; a file the code reads or ships as behaviour, such as a prompt, agent, template or skill file, is not docs). With no carried pass, or one without `finalSha` (a full stage run by an older version), every scoped re-run gets this check, so code fix-ups there always re-run full, also after a later full `wholeBranch` pass. The contract check, drift audit and docs sync hunt only what a delta touches there, still reading both sides of a contract and the code around a change in full. Unlisted repos run full. `check-args.mjs` prints a WARN line whenever it is set |
| `solo` | `false` | `true`: one author builds every part, then fixed probes per part instead of review cycles and merges (see **Solo**). A non-boolean throws, and so do more than 6 workstreams, workstreams in 2+ repos, `stage` and the args solo has no step for: "use full Hydra (drop solo)". `false` or unset: the run is unchanged |
| `stepTool` | none | a tool name (`/^[\w-]+$/`). When set, every worker prompt ends with a paragraph telling the worker to report its steps with that tool and to send `failed` only when its own attempt failed (findings and a red gate it was asked to run are results). Unset: prompts are unchanged. Adds about 55 tokens per agent |
| `workstreams[].lite` | `true` on sonnet without `reviewModel`, else `false` | the default for sonnet workstreams (routine, bounded work); an explicit `reviewModel` keeps the reviews; set `false` on a sonnet workstream that needs the opus review cycles. Lite: implement, then the clean-review validator alone (acceptance tests, swallowed errors, full-range test guard, gate, trial merge); no reviewer ever runs. A critical or major it files gets a fix and a delta validation per cycle, capped by `maxCycles` as usual. Still merged, and covered by the whole-branch pass. A lite workstream alone on its untouched base keeps the whole-branch integrated review (a reviewed one skips it), so every repo gets a reviewer |
| `workstreams[].humanCheck` | none | instructions for the user's by-eye check. Once this workstream merges, its repo's whole-branch pass waits for the answer; other merges do not (see Human checks in `<skill dir>/references/questions-and-resume.md`) |
| `workstreams[].checks` | none | extra commands (an e2e login, a contract probe) the author, fixer and both workstream validators run via `run-cmd.mjs` with a 540 s cap, reporting the exit code per command in the typed `checkExits` field; the whole-branch validator and each recheck run the checks of every merged, not-dropped workstream (each command once). The script rates the validators' exits: a red or timed-out check that is not known-red turns the gate red, a critical; a red check is never rerun (no flaky rule). A validator red where the author or fixer of that head reported 0 is labelled a false green. A missing or short `checkExits` from a validator is an attempt that never ran its gate. The merge and docs steps run no checks. The `gate` itself never gets a deadline |
| `workstreams[].knownRedChecks` | none | entries of that workstream's `checks` that are red at the base (any other entry throws): their exit is reported, never a finding. On the merged tip it is the union over the merged workstreams |
| `workstreams[].quickGate` | none | a faster gate the author and fixer run before each push, and reviewers use for probes. The full `gate` stays mandatory for both workstream validators, the merge, whole-branch fix rounds and rechecks, and docs |
| `repos[].smoke` | none | the safe local boot recipe the whole-branch validator and each whole-branch recheck run via `run-cmd.mjs` (own process group, hard timeout, leftover processes killed); a failed or timed-out smoke is critical; none = smoke skipped |
| `repos[].smokeTimeout` | `540` | smoke hard cap in seconds, an integer from 1 to 590 (stays under the agent shell's 600 s foreground limit) |
| `repos[].copyExcluded` | `[]` | paths inside the repo, git-ignored (e.g. in `.git/info/exclude`), that the gate needs, such as a local preview test. Every agent copies them from the user's checkout into each worktree it creates, before any gate, only after `git check-ignore` confirms they are ignored; absolute paths, `~` and `..` throw. Hygiene checks no commit carries them |
| `repos[].commitPrefix` | none | a non-empty string without a newline or a quote, e.g. `"chore: "`, put before the workstream merge commit subject, the merge step's other fixed commit subjects (shared-file edits, regenerated files) and the docs step's graph refresh |
| `repos[].reviewSharedEdits` | `false` | after a merge that applied shared-file edits, one opus `validator` checks exactly those commits (each edit against its intent, the gate, hygiene) inside the merge lock, so before the next merge lands; its findings (and a red gate) join the repo's whole-branch fix rounds. Opt-in, not automatic: defaults stay as before, and it costs one opus agent per such merge while the whole-branch validator already reruns every suite. Turn it on when shared edits are code-like (generated clients, lockfiles, contract digests) |

**Solo** (`solo: true`): for up to 6 small parts in one repo, where parallel
authors, per-workstream review cycles and merges cost more than they find. Each
workstream is a part; its `brief`, `gate`, `files`, `checks`, `after` and the
repo's `regen`, `copyExcluded`, `knownRed`, `smoke`, plus `acceptance`, `stopRule`
and `decisionLog`, apply as usual (a `dropped` part is not built). `branch` and
`model` stay required by the args check but are not used, nor are `reviewModel`,
`quickGate`, `lite`, `cycles`, `maxCycles`, `wbRounds`, `wbReviewModel` and `driftModel`. One
workflow call:

1. Build: one `implementer` on opus (effort high) builds every part in `after`
   order on the feature branch itself, one commit per part, the gate green before
   each commit. Shared and generated files are its own to commit in a solo run.
   Any block (`blocked`, `ok=false`) stops the run with its questions.
2. Probe: one `validator` per part on opus (effort high), all at once, read-only,
   given the part's brief, its commit range, the user's `decisionLog` and the
   author's decisions. Those decisions are claims to grill: only the brief and
   the user's log authorise behaviour, and an author decision that adds behaviour
   is a drift candidate. Each answers a fixed list of 13 probes plus 2 of its own
   picks (hard-rule negatives, paths, fail-open parsing, malformed input, vacuous
   pass, swallowed errors, duplicate rules, contract seam, boundaries, mutation,
   test integrity, drift, inventory), each `ran` with its command and result
   (exit code first) or `n/a` with a reason of a few words. The result is invalid
   and the step redone, as for a dead agent, when a probe is missing, a whole
   command, result or reason is empty or a placeholder (`none`, `n/a`, `skipped`,
   `-` and the like; "none found, exit 1" is an answer), a `ran` command starts
   with `none`, `n/a`, `not applicable`, `skipped` or `not run`, an `n/a` reason is under
   12 characters, probe 11, 12 or 13 is `n/a`, the inventory is empty or has a
   placeholder item, source, command or result, or `counts` do not match the
   findings; the redo names the rule each row broke. A missing done-when item is
   an honest row with `where` empty and the search the validator ran as its
   command and result.
   The part's `notes` list its `n/a` probes. With `regen` set, a diff the recipe
   produces at the commit under test is a stale generated file: a major finding.
3. Fix: one opus `implementer` fixes every blocker and every minor with a
   reproducer, each with a test red before the fix. It reads `acceptance` and
   the `stopRule` as the full-Hydra fixers do, and has no `carried` answer
   (solo has no whole-branch pass to hand a finding to).
4. Recheck: the part validators of those findings run again fresh, with the
   findings and the fixer's answers: every reproducer again, the red-before-fix
   test, and the siblings of each fix, plus the `acceptance` rows. The delta holds every part's fixes, so a
   hunk is an unasked change only if it serves no finding sent to the fixer in it,
   whatever its part. A sent finding the recheck neither verifies
   nor raises again stays open. A recheck that dies leaves its findings waiting:
   the next round rechecks them without sending them to the fixer again. At most
   one more fix round; what is still open is reported. A blocker the recheck
   accepts as `escalated` is the user's call: it holds the run (verdict `fail`)
   with its question, as an escalated blocker holds a merge in full Hydra.
5. Final: one opus `validator` on the whole branch: gate, hygiene, the inventory
   probe across every part and the cross-part seams (real producer → real consumer).
   Its inventory follows the same rules. A result invalid 3 times is reported
   as such, with its last reason, and its findings stay open. A fix step that
   died or did not finish skips it: the remote may hold an unvalidated push.

The repo verdict is `pass` only when the final pass passed on the head, every
part was probed, nothing blocking is open and nothing was escalated.
`tokenReserve` is checked before the probes, each fix round and the final pass.
With every part dropped no agent runs and the verdict is `skipped`.

Refused with one line (use full Hydra, drop `solo`): more than 6 parts; parts in
2+ repos, since a run of 2+ repos always carries a cross-repo contract check that
solo has no step for; `stage`; and the args solo has no step for: `humanCheck`,
`humanChecks`, `docsRepos`, `carryForward`, `resume`, `repos[].reviewSharedEdits: true`
and `repos[].commitPrefix`. So solo has no human-check pause, docs sync, drift
audit (probe 12 covers drift) or resume; the result fields: **Solo results** in
`<skill dir>/references/results.md`.

**After a solo `fail`:** a solo run is not resumable. Re-running it on the same
branch stops at the build once fix commits sit past the last part (it never
probes pre-fix part commits again); a branch that stopped before any fix is
built on where it left off; after an infra fault, re-run the same solo args. To
finish a branch that carries fixes, drop `solo` and re-run with `stage: "wholeBranch"`
on the same workstreams, or fix by hand; a blocked fixer's question is answered the
same way. That `wholeBranch` route is untested on a solo branch, and its integrated
review's seam inventory will be thin: it walks workstream merge commits, which a
solo branch has none of.

**Step reports** (`stepTool`, optional): when a progress panel offers a step
tool, read the `tools:` line of the agent files of the three settled types; only
if all three list it, pass its name as `stepTool`. Workers then report their steps
with it. The shipped agents list no step tool, so this needs the user's own.

## Sizing

**Size:** agents ≈ per workstream (implement + 1 review per cycle + fix and
validate per cycle with critical/major findings + 1 validator when a clean
review lands on an unvalidated head + merge; a rejected merge that returns to its
author adds fix + validate + merge, +3 once the named cycle count is reached, +4
otherwise and in converge mode, where a review of the fixed head follows) + per repo (2, +2 per whole-branch fix round, max `wbRounds`
rounds, +1 promote when a round pushed) + 1 contract check when 2+ repos + per
docs repo (1, +1 validator when it pushed, +1 promote when that passed) +1 fable drift audit when decisionLog is set; a repo whose one non-lite workstream merged onto its untouched base starts at 1, not 2. Every
dead agent can add up to 2 replacements, and after its first replacement dies a cheap sonnet health probe (`health <label>`, it runs `git --version`) decides the third: a failed probe ends the step as an infra fault ("died twice and the health probe failed (auth or tool access) … re-run with resumeFromRunId and resume") instead of a blind retry; a push step that reports done without a full 40-hex SHA gets a cheap repair call instead (it keeps the result and only re-reads the SHA). One workstream with a clean cycle 1 is
~9 (~8 when it merged onto its untouched base and the integrated review is skipped); two workstreams × 2 cycles is ~21.
A `lite` workstream (by default every sonnet one without `reviewModel`) drops the reviewer from every cycle: clean, it is implement + 1 validator + merge (3 agents instead of 4, and
the dropped one is the review a tier above the author, opus or fable); each blocker its validator files adds fix + delta validate (2, not 3+:
no review of the fixed head). A `resume` run adds 1 cheap state probe per repo and runs no agent for a workstream already merged. `reviewSharedEdits` adds 1 opus validator per merge that applied shared edits. A `solo` run is 1 build + 1 probe per part + 1 final, and each fix round
(at most 2) adds 1 fix + 1 recheck per part with findings sent to it. The
runtime runs at most min(16, CPUs−2) agents at once and caps a run at 1000
`agent()` calls (cached replays count).

**Time estimate:** wall time ≈ the longest workstream chain + the whole-branch
pass. Each agent on the chain ≈ its gate minutes (validators run new tests 3×)
+ ~5 min of agent time. One whole-branch pass measured 50-68 min with 13-15
agents on 3-5 min gates. Estimate ×3 when the exit is "no reviewer finds a
major" on language or heuristic rules.

**Session:** where the coordinator session runs decides what a usage limit or a
backgrounded session does to the run (the CLI's own docs, the "Workflows"
page, read 2026-12-04; the versions are the ones that page gives). Before the
Workflow call:

- A run pauses at a plan usage limit and continues after the reset only in
  an interactive terminal session (CLI 2.1.271 or later) or a local
  session started in the Desktop Code tab (2.1.319 or later), on a subscription
  without usage-based billing, with `autoContinueAtUsageLimit` on, for a limit
  that resets within 24 hours, at most twice per run. Anywhere else (print mode
  `-p`, the Agent SDK, a background session, Remote Control, an agent-team teammate,
  SSH, WSL, Dispatch, a scheduled task) the agents that hit the limit fail. If
  the session is one of those, or you cannot tell, say so to the user in one
  line before launching. Change no arg for it on your own: a `tokenBudget` is
  the user's choice.
- Tell the user to keep the session in the foreground while the run is in
  progress: no `/bg`, no `←`, no `Move to background and exit`, no exit. A
  backgrounded run continues only when the workflow is relaunched, the
  agents that were still running start over and spend their tokens again, and a
  run started from a script file outside the CLI's per-project folder (the run
  dir copy usually is) cannot be relaunched in the background session.
- After either one, read `<skill dir>/references/questions-and-resume.md` before
  re-running: a resumed call rebuilds its state from git.
