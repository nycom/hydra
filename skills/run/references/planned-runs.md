## Planned runs (a plan dir from a planner skill)

Read before section 1 of SKILL.md. A plan dir holds `launch.json` (the args),
the briefs and `seal.json`. Never invoke a planner skill yourself.

- **No sealed plan dir, a planner skill in the session's skill list:** ask once
  with AskUserQuestion: "Plan first (recommended)" / "Decompose as today". On
  "Plan first", tell the user to run the planner in its own session, then stop.
- **Sealed plan dir:** run `node <skill dir>/check-args.mjs <plan dir>`. It
  prints `args: PASS|FAIL …`, `seal: fresh|stale (<file>)|none` and
  `plan review: skip|run (<reason>)`.
  - `args` not `PASS`, or `seal: stale`: say which file changed and stop.
  - `plan review: skip`: skip the plan review of section 1 of SKILL.md.
    Otherwise review as usual.
- **Args:** read `launch.json` as the args. Fill `skillDir`, `repos[].knownRed`,
  `agentTypes` and `stepTool` as section 2 of SKILL.md says. Do not
  re-decompose.
- **Design:** a `Design handoff` block in a UI brief counts as the design spec
  for the "UI without a design spec" rule of SKILL.md.
- **Pair table:** the plan's pair table is input to the brief review, not a
  replacement for it.
- **Launch confirmation:** print the agent types and the sizing. Ask one launch
  card when the seal is from an earlier day, `knownRed` finds red, or an agent
  type is missing.
- **Handed:** after the Workflow call starts, append one line (date, run id) to
  `<plan dir>/handed`.
