## Planned runs (a plan dir from a planner skill)

Read before section 1 of SKILL.md. A planner skill is one whose description
says it writes a sealed plan dir for `/hydra:run <plan dir>`. A plan dir holds
`launch.json` (the args), the briefs and `seal.json`. Never invoke a planner
skill yourself.

- **No plan exists, a planner skill in the session's skill list:** ask once
  with AskUserQuestion: "Plan first (recommended)" / "Decompose as today". On
  "Plan first", tell the user to run the planner in its own session, then stop.
  A user who brings a plan of their own (prose, a spec) is not asked. No
  AskUserQuestion, or the user already said to decompose: decompose as today.
- **Already launched:** `<plan dir>/handed` exists. Do not launch the plan
  again: run check-args as the next bullet says, then resume as
  `<skill dir>/references/questions-and-resume.md` says ("Args of a resumed
  call"). The run id is on the last line of `handed`. `seal: stale
  (decisions.md)` is expected here and does not stop: the coordinator appends
  the user's answers to the `decisionLog`, which is `<plan dir>/decisions.md`.
  `seal: stale` naming any other file still stops.
- **Sealed plan dir:** run `node <skill dir>/check-args.mjs <plan dir>`. It
  prints `args: PASS|FAIL …`, `seal: fresh|stale (<file>)|none` and
  `plan review: skip|run (<reason>)`.
  - `args: FAIL …`: print that line and stop.
  - `seal: stale (<file>)`: print that line and stop.
  - `plan review: skip`: skip the plan review of section 1 of SKILL.md.
    Otherwise review as usual.
  - A `WARN …` line never stops a run: print it and go on.
- **The plan dir is read-only for hydra:** the values you fill (`skillDir`,
  `stepTool`, `agentTypes`, `repos[].knownRed`) and every brief-review fix go
  into the args you pass, never into a plan-dir file. You write only
  `<plan dir>/handed` and the answers you append to `decisions.md`. A
  structural fix (workstream ids, `files`, `after`) goes back to the planner:
  say what must change, then stop.
- **Args:** read `launch.json` as the args. Do not re-decompose. Fill
  `skillDir` as the args table of section 3 of SKILL.md says, `agentTypes` as
  the "Agent types" paragraph of SKILL.md says, `repos[].knownRed` from the
  known-red baseline of section 2 of SKILL.md, and `stepTool` as
  `<skill dir>/references/args-and-sizing.md` says ("Step reports").
- **Design:** every brief carries a `Design handoff:` line, copied from that
  workstream's block under `## Design handoff` in the plan's `ux.md`; a brief
  with no UI reads `Design handoff: no UI`. In a UI brief that line counts as
  the design spec for the "UI without a design spec" rule of SKILL.md.
- **Pair table:** the plan's pair table is input to the brief review, not a
  replacement for it.
- **Launch confirmation:** print the agent types and the sizing. Ask one launch
  card when `seal.json` `sealedAt` (UTC) falls on an earlier day than today, or
  a repo's base no longer points at its `baseSha` in `seal.json` (`repos` is
  keyed by absolute repo path: compare `git -C <repo> rev-parse origin/<base>`),
  or `knownRed` finds red, or an agent type is missing.
- **Handed:** after the Workflow call starts, append one line (date, run id) to
  `<plan dir>/handed`.
