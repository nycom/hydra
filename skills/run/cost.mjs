#!/usr/bin/env node
// Cost of one Workflow run from its Transcript dir: node cost.mjs <Transcript dir> [<coordinator session .jsonl>]
// Prints {outputTokens, contextTokens, context, agents, wallMinutes, byStage, failed, unfinished, perAgent, toolCalls}: byStage uses the evals
// run-file stage names; contextTokens sums input + cache creation + cache read tokens over every API call (reported,
// not scored); context splits it into input, cacheWrite and cacheRead, which cost very different amounts;
// coordinator (only with a session file) is that whole session's calls, output and context, never in the run totals; wallMinutes spans the first to the last transcript timestamp; failed = agents with a "failed"
// journal row, unfinished = started with no result or failed row; perAgent = per started agent {label, calls (API calls),
// firstContext (context tokens of its first call), toolCalls, readOnlyCalls}; toolCalls = {total, readOnly, readOnlyShare}
// over the run (read-only: Read, Grep, Glob; Bash counts as not read-only, since its command is never read).
// Reads only journal.jsonl and the usage, timestamp and tool_use name fields of agent-<agentId>.jsonl, never message text or tool input.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const STAGES = ['implement', 'review', 'fix', 'validate', 'merge', 'wholeBranch', 'contracts', 'docs']
const PHASE = { Implement: 'implement', Merge: 'merge', 'Whole-branch': 'wholeBranch', Contracts: 'contracts', 'Drift audit': 'contracts', 'Docs sync': 'docs' } // the drift audit is a cross-repo read like the contract check
// solo: a part's probe and recheck validate, the one fixer's round fixes
const SOLO = { probe: 'validate', recheck: 'validate', fix: 'fix' }
const stageOf = ({ label = '', phase }) => { const l = label.replace(/ attempt \d+$/, ''); return PHASE[phase] || (phase === 'Review cycles' && (l.match(/ (review|fix|validate) c\d+$/)?.[1] || SOLO[l.match(/^(?:health )?(?:.+ (probe)|.+ (recheck) r\d+|solo (fix) r\d+)$/)?.slice(1).find(Boolean)])) }
const lines = f => readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))

// a streamed message repeats its id; its last usage line is the final count
const usages = rows => { const m = new Map(); for (const r of rows) if (r.message?.usage) m.set(r.message.id, r.message.usage); return [...m.values()] }
const total = (us, k) => us.reduce((s, u) => s + (u[k] || 0), 0)
const READ_ONLY = ['Read', 'Grep', 'Glob']
// tool_use names, once per call id: a streamed message repeats its content
const tools = rows => [...new Map(rows.flatMap(r => Array.isArray(r.message?.content) ? r.message.content : []).filter(p => p?.type === 'tool_use').map(p => [p.id, p.name])).values()]
const split = us => ({ input: total(us, 'input_tokens'), cacheWrite: total(us, 'cache_creation_input_tokens'), cacheRead: total(us, 'cache_read_input_tokens') })

export function cost(dir, session) {
  const rows = lines(join(dir, 'journal.jsonl'))
  const started = rows.filter(r => r.type === 'started')
  const ended = type => new Set(rows.filter(r => r.type === type).map(r => r.agentId))
  const [done, failed] = [ended('result'), ended('failed')]
  const byStage = Object.fromEntries(STAGES.map(s => [s, { tokens: 0, agents: 0, contextTokens: 0 }]))
  const context = { input: 0, cacheWrite: 0, cacheRead: 0 }
  const perAgent = []
  let outputTokens = 0, contextTokens = 0, first = Infinity, last = -Infinity
  for (const a of started) {
    const stage = stageOf(a)
    if (!stage) throw new Error(`unmapped agent: ${a.label} (phase ${a.phase})`)
    const f = join(dir, `agent-${a.agentId}.jsonl`)
    const rows = existsSync(f) ? lines(f) : []
    for (const r of rows) {
      const t = Date.parse(r.timestamp)
      if (t) { first = Math.min(first, t); last = Math.max(last, t) }
    }
    const us = usages(rows), kinds = split(us)
    const tokens = total(us, 'output_tokens')
    const ctx = kinds.input + kinds.cacheWrite + kinds.cacheRead
    for (const k in context) context[k] += kinds[k]
    byStage[stage].tokens += tokens
    byStage[stage].agents++
    byStage[stage].contextTokens += ctx
    outputTokens += tokens
    contextTokens += ctx
    const names = tools(rows), u0 = split(us.slice(0, 1))
    perAgent.push({ label: a.label, calls: us.length, firstContext: u0.input + u0.cacheWrite + u0.cacheRead, toolCalls: names.length, readOnlyCalls: names.filter(n => READ_ONLY.includes(n)).length })
  }
  const calls = perAgent.reduce((s, a) => s + a.toolCalls, 0), readOnly = perAgent.reduce((s, a) => s + a.readOnlyCalls, 0)
  const labels = test => started.filter(a => test(a.agentId)).map(a => a.label)
  return {
    outputTokens, contextTokens, context, agents: started.length, wallMinutes: last > first ? Math.round((last - first) / 6000) / 10 : 0, byStage,
    ...(session && (us => ({ coordinator: { calls: us.length, outputTokens: total(us, 'output_tokens'), context: split(us) } }))(usages(lines(session)))),
    failed: labels(id => failed.has(id)), unfinished: labels(id => !done.has(id) && !failed.has(id)),
    perAgent, toolCalls: { total: calls, readOnly, readOnlyShare: calls ? Math.round(readOnly / calls * 1000) / 1000 : 0 },
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) { console.error('usage: node cost.mjs <Transcript dir> [<coordinator session .jsonl>]'); process.exit(2) }
  console.log(JSON.stringify(cost(process.argv[2], process.argv[3]), null, 2))
}
