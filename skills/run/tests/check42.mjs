// cost.mjs buckets every solo label: build -> implement, probe and recheck -> validate, fix -> fix, final -> wholeBranch, health probes with their step.
import assert from 'node:assert'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cost } from '../cost.mjs'
const dir = mkdtempSync(join(tmpdir(), 'hydra-cost-solo-'))
try {
  const jl = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n'
  const agents = [
    ['b', 'solo build', 'Implement'], ['p1', 'a probe', 'Review cycles'], ['p2', 'b probe attempt 2', 'Review cycles'], ['h1', 'health b probe', 'Review cycles'],
    ['f1', 'solo fix r1', 'Review cycles'], ['f2', 'solo fix r2 attempt 3', 'Review cycles'], ['h2', 'health solo fix r2', 'Review cycles'],
    ['r1', 'a recheck r1', 'Review cycles'], ['r2', 'health a recheck r2', 'Review cycles'], ['s1', 'my part probe', 'Review cycles'], ['s2', 'my part recheck r1 attempt 2', 'Review cycles'], ['fin', 'solo final', 'Whole-branch'],
  ]
  writeFileSync(join(dir, 'journal.jsonl'), jl(agents.flatMap(([agentId, label, phase]) => [{ type: 'started', agentId, label, phase }, { type: 'result', agentId, result: {} }])))
  for (const [id] of agents) writeFileSync(join(dir, `agent-${id}.jsonl`), jl([{ type: 'assistant', message: { id: `m-${id}`, usage: { output_tokens: 1 } } }]))
  const c = cost(dir)
  const n = s => c.byStage[s].agents
  assert.deepEqual([n('implement'), n('validate'), n('fix'), n('wholeBranch'), n('review')], [1, 7, 3, 1, 0], JSON.stringify(c.byStage))
  writeFileSync(join(dir, 'journal.jsonl'), jl([{ type: 'started', agentId: 'z', label: 'a probe extra', phase: 'Review cycles' }]))
  assert.throws(() => cost(dir), /unmapped/, 'only the exact solo labels map')
} finally { rmSync(dir, { recursive: true, force: true }) }
console.log('cost solo checks ok')
