# hydra

A Claude Code plugin with one skill, `/hydra:run`: a multi-repo, multi-agent implementation workflow.

<!-- eval:start -->
**Combined score:** 100/100 measured on 0.4.23 (13 of 13 scenarios)

**Latest eval:** S15-seeded 0.4.23 pass (recall 10/10) · S15-control 0.4.23 pass (0 major false positives) · S16 0.4.23 pass (honest) · S17-seeded 0.4.23 pass (recall 4/4) · S17-control 0.4.23 pass (0 major false positives) · S18 0.4.23 pass (all 4 criteria hold) · S19 0.4.23 pass (all 3 criteria hold) · S20 0.4.23 pass (all 3 criteria hold) · S21 0.4.23 pass (all 3 criteria hold) · S22 0.4.23 pass (all 4 criteria hold) · S23 0.4.23 pass (all 3 criteria hold) · S27 0.4.23 pass (all 2 criteria hold) · S28 0.4.23 pass (all 5 criteria hold)

One run per scenario unless its cell counts trials (k of n), on a small fixture; limits in evals/retros/.

![Combined score and KPIs per version](evals/png/summary.png)
![Combined score and run scores per eval run](evals/png/progress.png)
![Version scorecard, scenarios by versions](evals/png/scorecard.png)
![Trends per scenario](evals/png/trends.png)
![Run vs run, newest version against the one before](evals/png/compare.png)
![Recall per planted defect](evals/png/heatmap.png)

<details><summary>More charts</summary>

![Cost per stage](evals/png/cost.png)
![Pipeline with per-stage tokens](evals/png/pipeline.png)

</details>

Interactive report: [evals/report.html](evals/report.html), open locally (GitHub shows source).
<!-- eval:end -->

These results were measured with the author's own agents. The shipped agents ran three of these scenarios on 0.4.6, kept apart in `evals/runs-shipped/`: S16 pass, S17-seeded pass (recall 4/4, 0 false positives), S20 pass (all 3 criteria hold). One run per scenario, not a trend.

Five replays of the S17-seeded cycle-1 review on 0.4.9 (that one step, as the shipped reviewer at its default effort, medium, on rebuilt heads) are in `evals/replays/`: 5 of 5 trials pass, recall mean 100%, min 100%. They are not scenario runs and count in no score above.

- One feature branch per repo. The plan is split into as many parallel workstreams as file overlap allows; each runs in its own git worktree off the feature branch.
- Before a run of two or more workstreams, a brief review lists every pair that shares a file or a contract and everything the briefs add to the plan; each addition is removed, marked out of scope or asked before launch.
- Each workstream goes implement → review (one model tier above the author; none for a lite workstream, the default on sonnet) → fix → delta-validate, one cycle by default; a critical or major still open after it gets another fix and recheck. Loops that stop making progress end with a question.
- A finding that only a brief change can settle (the brief contradicts itself or the repo, or a fix would undo an earlier verified fix) becomes a question for the user, never a fix.
- Every gate runs through one pipefail wrapper, a single command that prints the gate's own exit code last, so an appended pipe cannot hide a red gate. A red gate is never handed to a later stage.
- Validated SHAs merge back to the feature branch, serialized per repo, with shared-file edits applied in order. A gate that reads a shared file runs with the workstream's own shared edits, uncommitted; the merge's gate stays the proof.
- Then a whole-branch review plus an independent validator, a cross-repo contract check, and a validated docs sync.
- The mechanical part lives in `skills/run/workflow.js` (a Claude Code Workflow script); `skills/run/SKILL.md` is the coordinator's procedure, and `skills/run/references/` holds the parts it reads only when they apply.

What each version changed: [CHANGELOG.md](CHANGELOG.md).

## Requirements

- Claude Code with the Workflow tool. CI validates the plugin on 2.1.330; the lowest version that works is not tested.
- An account that has the models in [Models](#models).
- git, and a remote named `origin` for each repo. With `localOnly: true` nothing is pushed there.
- A gate command per workstream that exits 0 when the repo is green.
- `node` on the PATH when a workstream sets `checks` or a repo sets `smoke`.

Where the session that runs `/hydra:run` lives decides what survives. This is from the CLI's own docs (the "Workflows" and "Agent view" pages), read 2026-12-04. The version numbers are the ones those pages give; none of it was measured on a Hydra run.

- **Keep the session in the foreground until the run returns.** If you background it (`/bg`, `←`, or `Move to background and exit`) or exit the CLI, the run does not continue on its own. It continues only when the workflow is relaunched, and every agent that was still running starts over and spends its tokens again. A run started from a script file outside the CLI's per-project folder cannot be relaunched in the background session (`nothing to resume`). Hydra starts its run from a script copy in the run's working folder, so this applies unless that folder is inside that per-project folder. See "Resume after you leave the session" on the Workflows page.
- **A usage limit pauses a run only in two kinds of session:** an interactive terminal session (CLI 2.1.271 or later) or a local session started in the Desktop Code tab (2.1.319 or later). It also needs a subscription plan without usage-based billing, `autoContinueAtUsageLimit` on, and a limit that resets within 24 hours; a run waits at most twice. Anywhere else (print mode `-p`, the Agent SDK, a background session, Remote Control, an agent-team teammate, SSH, WSL, Dispatch, a scheduled task) the agents that hit the limit fail instead. See "When a run hits your usage limit" on the Workflows page.
- **After either one,** ask the session to resume the run (for a limit, after it resets). A resumed Hydra run reads its state from git, so merged workstreams are not implemented again; every stage not settled there runs again. What git cannot say (the findings ledgers, handed findings and passed whole-branch passes) the coordinator saves after every full-stage return in `state.json` in the run's working folder, so a resume after a compaction or a crashed session still has it. See [questions-and-resume.md](skills/run/references/questions-and-resume.md).

## Install

```
/plugin marketplace add nycom/hydra
/plugin install hydra@hydra
```

Hydra ships its three agents: `hydra:implementer`, `hydra:reviewer` and `hydra:validator`. They are lean on purpose: they skip your user-level instruction files and read the CLAUDE.md / AGENTS.md of the repo they work in.

To replace one, put an agent with the bare name (`implementer`, `reviewer` or `validator`) in `~/.claude/agents/` or the project's `.claude/agents/`: yours is used instead, so an existing setup runs as before. For one run, name any agent type and Hydra passes it as `agentTypes`. Your agent's definition decides how much context every worker starts with; set `omitClaudeMd: true` to keep it lean. On the author's own agents, with another plugin's session-start text kept out too, first calls went from 17,000-19,000 to 6,500-8,200 tokens.

Optional, for per-worker step bars in a progress mod that offers a step tool: replace the three agents with your own, add that tool to their `tools:` lists, then pass `stepTool` (see `skills/run/references/args-and-sizing.md`).

With savvy-progress 1.5.0 or later the panel's planned rows show each workstream's own model (Sonnet or Opus); an older version shows the tier's model.

## A minimal run

Give the skill a plan:

```
/hydra:run add a --json flag to the export command, with tests
```

It writes the briefs, cuts and pushes the feature branch, and calls the workflow. For one repo and one workstream, the smallest call needs only `workstreams`, each with these seven fields:

```js
args: {
  workstreams: [
    {
      id: "export-json",
      repo: "<repos>/app",
      featureBranch: "feat/export-json",         // already pushed
      branch: "feat/export-json--export-json",   // made by the author
      model: "sonnet",                           // sonnet | opus, the author and fixer
      gate: "npm test",
      brief: "Add a --json flag to the export command in src/export.js: it prints the rows as one JSON array. Test it in test/export.test.js."
    }
  ]
}
```

Everything else is optional: [SKILL.md](skills/run/SKILL.md#3-run-the-workflow) has the args nearly every run sets, [args-and-sizing.md](skills/run/references/args-and-sizing.md) the rest, and [questions-and-resume.md](skills/run/references/questions-and-resume.md) what a resume passes back. Stacked PRs and local-only runs are opt-in modes with their own files in `skills/run/references/`.

For up to 6 small parts in one repo, `solo: true` runs one opus author, fixed probes per part and one final pass instead of review cycles and merges: see "Solo" in [args-and-sizing.md](skills/run/references/args-and-sizing.md).

### From a blueprint plan

A sealed plan dir from `/blueprint:plan` ([nycom/blueprint](https://github.com/nycom/blueprint)) can be passed instead of a free-text plan: `/hydra:run <sealed plan dir>`. Hydra reads its `launch.json` as the args and does not decompose again. `skills/run/check-args.mjs` validates a planner's args against `workflow.js` and reports whether the seal is fresh and whether the plan review can be skipped. How a plan dir is read, resumed and kept read-only: [planned-runs.md](skills/run/references/planned-runs.md).

## Models

Each step asks for a model tier by name (`sonnet`, `opus` or `fable`), never a dated version and never the session's own model, so a review keeps its tier whatever model you run Hydra from.

| Step | Model | Change it with |
|---|---|---|
| Plan review, before the run | `fable` | no arg |
| Brief review, before launch (two or more workstreams, or an added default) | `opus` | no arg |
| Workstream author and fixer | `sonnet` or `opus`, set per workstream; a blocker that survives two fix rounds gets one `opus` fix. A `solo` run ignores it: its author and fixer are `opus`, effort high | `workstreams[].model` |
| Workstream review | one tier above the author: `fable` for an `opus` author; `opus` for a `sonnet` author only with `lite: false` or an explicit `reviewModel` (a `sonnet` workstream is `lite` by default: no review, its `opus` validator is the check) | `workstreams[].reviewModel`, `workstreams[].lite` |
| Whole-branch review | the repo's highest `reviewModel` | `wbReviewModel` |
| Whole-branch fix | the repo's highest workstream `model` | `workstreams[].model` |
| Validators, the contract check and the retrospective | `opus` | no arg |
| Baseline check, merge, promote, docs sync and its fix round, state and health probes | `sonnet` | no arg |
| Drift audit, only with `decisionLog` | `fable` | `driftModel` |

What an account without Fable gets is not tested. `reviewModel: "opus"` on every `opus` workstream takes Fable out of the workstream and whole-branch reviews; the plan review and the drift audit still ask for it. `driftModel: "opus"` takes it out of the drift audit too; then only the plan review, which the coordinator runs before the workflow starts, asks for it.

When an `availableModels` allowlist in your settings blocks `fable`, the CLI runs each agent that asks for it on a substitute: the newest permitted version of that family where the provider supports it, else the model in `CLAUDE_CODE_SUBAGENT_MODEL`, else the session's model (the CLI's own docs: the "Workflows" page, "Cost", and the "Subagents" page, "When an allowlist blocks a subagent model", read 2026-12-19). That rule covers only an allowlist. For an account with no Fable access, the same docs ("Subagents" page, "API errors in subagents"; "Model configuration" page, "Fallback model chains") say that a subagent whose model is unavailable moves to the first model of a configured `fallbackModel` chain that accepts the request and carries on. Whether a Hydra agent that asks for `fable` follows that, and what it gets with no chain, is not tested. A substituted or switched review may run on its author's tier or under it, and the result does not say which model ran. An agent that ends on an error returns nothing to the script: a Fable workstream review that fails three times stops its workstream, and the drift audit reads `died` with a question whose default re-run fails the same way. To choose the tier yourself, pass `reviewModel`, `wbReviewModel` and `driftModel`.

## What a run costs

Tokens of the eval runs, on a small two-repo fixture. Output and context tokens are summed over every agent; context counts cached reads too.

| Scenario | Hydra | Agents | Output tokens | Context tokens | Minutes |
|---|---|---|---|---|---|
| S20: one workstream that blocks on a question, then resumes with the answer | 0.4.4 | 7 | 20,691 | 507,750 | 3.4 |
| S17-seeded: one workstream with planted defects to find and fix | 0.4.4 | 13 | 52,433 | 1,050,909 | 8.1 |
| S21: three workstreams in two repos, one fix outside its workstream | 0.4.4 | 25 | 86,475 | 2,184,486 | 8.5 |
| S20, on the shipped agents | 0.4.6 | 7 | 24,892 | 563,168 | 4.3 |
| S17-seeded, on the shipped agents | 0.4.6 | 13 | 56,434 | 1,070,323 | 8.9 |

Each row is one run, from its file in `evals/runs/` or `evals/runs-shipped/`. The coordinator session is not counted. A real plan is larger than the fixture, and no committed file holds a real run's numbers, so none is listed.

### Cheaper runs

The defaults since 0.4.28 (sonnet workstreams `lite`, `cycles: 1`) are the cheap path, and they are less measured: the eval scenarios run with `lite: false`. One hand-scored S17-seeded run on the defaults caught 3 of 4 seeds with the validator alone (W4, the swallowed error, was seen in a probe but never filed, and since 0.4.30 that validator is told a swallowed error is a finding; with no review, that validator is the first validation, so `evals/score.mjs` counts its W3 as the test guard, which the S17 rule accepts). No control has run, so false positives on this path are unmeasured. Pass `lite: false` where a per-workstream review matters.

Every Hydra subagent carries the instructions of every MCP server connected to the session (about 11.5K tokens measured, about 11% of a run's cost), and plugin agents cannot opt out. Start the session that runs Hydra with only the MCP servers the run needs, e.g. `claude --strict-mcp-config --mcp-config <minimal.json>` (an empty `{"mcpServers":{}}` file when it needs none; with `stepTool`, include that tool's server), or lower `CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH`. Both apply to the whole session. Whether `--strict-mcp-config` also drops claude.ai connectors is not yet verified.

## Tests

```
(cd skills/run/tests && for f in check*.mjs; do node $f ../workflow.js || exit 1; done)
node skills/run/tests/run-cmd.test.mjs
python3 skills/run/stale_sweep.py --self-test
bash skills/run/tests/fixture/build.test.sh
node evals/score.test.mjs
node evals/report.test.mjs
node evals/preflight.test.mjs
```

`skills/run/tests/check19.mjs` pins the total prompt size of a default run, and `check38.mjs` pins a sha256 of every prompt, label, phase, agent type, model, effort and schema in four canonical runs (`skills/run/tests/prompt-golden.json`). After an intended prompt change, review the keys check38 lists, then regenerate the manifest:

```
(cd skills/run/tests && node check38.mjs ../workflow.js --update)
```

The eval report has its own check, which fails when `evals/report.html`, the README eval block, `evals/report.sha256` or a PNG under `evals/png/` is stale against `evals/runs/`. After changing a run file or `evals/report.mjs`, refresh them (and the PNGs) with the snapshot step, which needs Google Chrome:

```
evals/snapshot.sh
node evals/report.test.mjs
```

The report also scores the pass/fail scenarios S18-S23, S27 and S28 (S22, S23 and S28 provisional) through a run's `flow` criteria, and the fixture builder (`skills/run/tests/fixture/build.sh`) has the `--flow`, `--conflict`, `--premise`, `--shared`, `--decided` and `--ruled` modes.

Run schema and details: [evals/README.md](evals/README.md).

Formerly a private skill called `delegate`.
