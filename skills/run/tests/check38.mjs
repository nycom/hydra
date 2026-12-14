// Prompt golden manifest: a sha256 per agent call (prompt + label, phase, agentType, model, effort, schema) in prompt-golden.json.
// check19's size pin misses a same-length edit, a reorder and a schema change; this one names the call that moved.
// Regenerate: cd skills/run/tests && node check38.mjs ../workflow.js --update
// Use it after any intended prompt, label, phase, model, effort or schema change; review the printed key list first.
import { Run } from './run.mjs'
import assert from 'node:assert'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
const SHA = n => (n + '').padStart(40, 'a')
const parallel = fs => Promise.all(fs.map(f => f().catch(() => null)))
const free = { total: null, spent: () => 0, remaining: () => Infinity }
const push = { status: 'done', ok: true, tests: 't', gateTail: 'gate exit=0', sharedEdits: [], decisions: [], questions: [], notes: [] }
const green = { green: true, summary: '12 passed', command: 'npm test', flaky: [] }
const F = (id, severity = 'major', where = 'x.py:3') => ({ id, severity, kind: 'bug', where, issue: `issue ${id}`, evidence: 'test t1 red' })
const ws = (id, extra = {}) => ({ id, repo: '/r/one', featureBranch: 'f', branch: `f--${id}`, model: 'sonnet', brief: `brief ${id}`, gate: 'npm test', files: [`${id}/`], ...extra })
const MANIFEST = new URL('./prompt-golden.json', import.meta.url)
const UPDATE = process.argv.includes('--update')
const REGEN = 'cd skills/run/tests && node check38.mjs ../workflow.js --update'

function mock(args, sc) {
  const calls = [], head = {}, seen = {}
  const repoOf = L => { const w = args.workstreams.find(w => L.startsWith(`${w.id} `)); return w ? w.repo : `/r/${L.split(' ')[0]}` }
  const agent = async (p, o) => {
    const L = o.label.replace(/ attempt \d$/, ''), id = L.split(' ')[0], repo = repoOf(L)
    calls.push({ p, o })
    seen[L] = (seen[L] || 0) + 1
    const own = sc[L]?.(p, seen[L])
    if (own === null) return null
    if (L.startsWith('health ')) return { ok: true, notes: 'git version 2', ...own }
    if (L.endsWith(' state')) return { featureSha: SHA(4000), workstreams: [], ...own }
    if (L.endsWith('implement')) return (head[id] = SHA(id.charCodeAt(0)), { ...push, sha: head[id], ...own })
    if (/fix c(\d)/.test(L)) { const r = { ...push, sha: SHA(200 + id.charCodeAt(0) * 10 + seen[L]), answers: [], ...own }; head[id] = r.sha; return r }
    if (/review c\d/.test(L)) return { headSha: head[id], findings: [], ...own }
    if (/validate c\d/.test(L)) return { headSha: head[id], gate: green, evidence: 'e', verified: [], open: [], questions: [], ...own }
    if (L.endsWith('merge')) { const pre = head[repo] || SHA(40); head[repo] = SHA(5000 + id.charCodeAt(0) * 10 + seen[L]); return { ...push, sha: head[repo], preMergeSha: pre, baseAtMerge: SHA(40), ...own } }
    if (/ shared check m\d+$/.test(L)) return { verdict: 'pass', sections: 's', sha: head[repo], tests: 't', gate: green, findings: [], ...own }
    if (L.endsWith(' review')) return { headSha: head[repo] || SHA(4000), findings: [], seams: 'none', ...own }
    if (L.endsWith(' docs fix')) return { baseSha: SHA(900), sha: SHA(950), files: ['README.md'], prBody: false, ok: true, tests: 't', notes: [], ...own }
    if (L.endsWith(' docs revalidate')) return { verdict: 'pass', sections: 's', sha: SHA(950), tests: 't', gate: green, findings: [], ...own }
    if (L.endsWith(' docs validate')) return { verdict: 'pass', sections: 's', sha: SHA(900), tests: 't', gate: green, findings: [], ...own }
    if (L.endsWith(' validate')) return { verdict: 'pass', sections: 's', sha: head[repo] || SHA(4000), tests: 't', gate: green, findings: [], verified: [], questions: [], ...own }
    if (/fix r(\d)/.test(L)) { const r = { ...push, sha: SHA(70 + +L.at(-1)), answers: [], ...own }; head[repo] = r.sha; return r }
    if (/recheck r\d/.test(L)) return { verdict: 'pass', sections: 's', sha: head[repo], tests: 't', gate: green, findings: [], verified: [], questions: [], ...own }
    if (L.endsWith(' docs')) return { baseSha: head[repo] || SHA(4000), sha: '', files: [], prBody: false, ok: true, tests: 't', notes: [], ...own }
    if (L.endsWith(' promote')) return { ok: true, sha: (p.match(/ to ([0-9a-f]{40})\./) || [])[1], notes: [], ...own }
    if (L === 'drift') return { ok: true, notes: [], sections: 's', drift: [], ...own }
    if (L === 'contracts') return { verdict: 'pass', sections: 's', findings: [], ...own }
    throw new Error('unmocked ' + L)
  }
  return { agent, calls }
}

const busy = { 'a review c1': () => ({ findings: [F('c1-F1')] }), 'a validate c1': () => ({ verified: ['c1-F1'] }), 'one validate': () => ({ verdict: 'fail', findings: [F('V-F1')] }) }
const CF = { call: 1, workstreams: { a: { handed: [F('c1-F1')], open: [], findings: [] } }, repos: { '/r/one': { shared: [] } } }
// each scenario: args, mock overrides, and a proof it ran the feature it is named for
const SCENARIOS = {
  'default': { args: { cycles: 1, workstreams: [ws('a')] }, sc: {},
    check: ls => assert(ls.includes('a implement') && ls.includes('one docs'), 'default run') },
  'two-repos-fix-docs': { args: { cycles: 1, workstreams: [ws('a', { lite: false }), ws('b', { repo: '/r/two' })], repos: [{ repo: '/r/one', reviewSharedEdits: true }] },
    // a: lite false, so the reviewed path stays pinned; b: the sonnet default (lite)
    // a: one death (attempt 2) and a shared edit (shared check, medium-effort merge); b: two deaths (health probe, attempt 3); two docs: a blocking finding, then the docs fix round
    sc: { ...busy, 'one recheck r1': () => ({ verified: ['V-F1'] }), 'one docs': () => ({ sha: SHA(900), files: ['README.md'] }),
      'a implement': (p, k) => k === 1 ? null : {},
      'a fix c1': () => ({ sharedEdits: [{ file: 'README.md', intent: 'document --dry-run' }] }), // each author returns the complete list, so the last one counts
      'b implement': (p, k) => k <= 2 ? null : {},
      'two docs': () => ({ sha: SHA(901), files: ['README.md'] }),
      'two docs validate': (p, k) => k === 1 ? { verdict: 'fail', sha: SHA(901), findings: [F('D-F1', 'major', 'README.md:2')] } : { sha: SHA(901) },
      'two docs revalidate': () => ({ sha: SHA(950) }) },
    check: (ls, calls) => {
      for (const l of ['a fix c1', 'one fix r1', 'one docs', 'two docs', 'contracts', 'a shared check m1', 'two docs fix', 'two docs revalidate', 'health b implement', 'a implement attempt 2', 'b implement attempt 3']) assert(ls.includes(l), 'two-repos-fix-docs never reached ' + l)
      assert(calls.some(c => c.o.label === 'a merge' && c.o.effort === 'medium'), 'two-repos-fix-docs: a merge with shared edits did not run at effort medium') } },
  'resume-carryForward': { args: { cycles: 1, workstreams: [ws('a')], resume: 'run-1', carryForward: CF }, sc: { 'one recheck r1': () => ({ verified: ['a:p:c1-F1'] }),
      'a implement': (p, k) => k === 1 ? { sha: 'abc123' } : {}, // the malformed-sha repair tail
      'a validate c1': (p, k) => k === 1 ? { gate: { ...green, command: '' } } : {} }, // the gate-not-run tail
    check: (ls, calls) => {
      assert(ls.includes('one state') && calls.some(c => c.p.includes('p:c1-F1')), 'resume with a carried finding')
      assert(calls.some(c => c.o.label === 'a implement attempt 2' && c.p.includes('is not a full 40-hex SHA')), 'resume: no malformed-sha repair tail')
      assert(calls.some(c => c.o.label === 'a validate c1 attempt 2' && c.p.includes('returned without running the gate')), 'resume: no gate-not-run tail') } },
  'stepTool-localOnly-decisionLog': { args: { cycles: 1, workstreams: [ws('a')], stepTool: 'x__step', localOnly: true, decisionLog: '/t/decisions.md' }, sc: { 'a implement': (p, k) => k === 1 ? { sha: '0'.repeat(40) } : {} }, // a fabricated result, retried
    check: (ls, calls) => assert(ls.includes('a implement attempt 2') && calls.some(c => c.o.label === 'a implement attempt 2' && c.p.includes('so its whole result is discarded')) && ls.includes('drift') && calls.every(c => c.o.label.startsWith('health') || c.p.includes('x__step')) && calls.some(c => c.p.includes('hydra-local') && c.p.includes('/t/decisions.md')), 'stepTool, localOnly and decisionLog') },
}

const hashes = async (name) => {
  const { args, sc, check } = SCENARIOS[name]
  const m = mock(args, sc)
  let timer
  const hung = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`${name} hung`)), 2000) })
  const r = await Promise.race([Run(structuredClone(args), m.agent, parallel, () => {}, free), hung]).finally(() => clearTimeout(timer))
  // a pinned crashed or failed run would make the golden a record of the failure
  for (const x of r.repos) assert(x.verdict === 'pass' && !(x.escalations || []).some(e => /crashed/.test(e)) && !/crashed/.test(x.sections || ''), `${name}: repo ${x.repo} ${x.verdict} ${JSON.stringify(x.escalations)}`)
  for (const w of r.workstreams) assert(w.status === 'done' && w.merged !== false, `${name}: workstream ${w.id} ${w.status}`)
  check(m.calls.map(c => c.o.label), m.calls)
  const out = {}
  for (const { p, o } of m.calls) {
    const { label, phase, agentType, model, effort, schema } = o
    let key = `${name}/${label}`
    for (let k = 2; key in out; k++) key = `${name}/${label}#${k}`
    out[key] = createHash('sha256').update(p + '\n' + JSON.stringify({ label, phase, agentType, model, effort, schema })).digest('hex')
  }
  return out
}

const now = {}
for (const name of Object.keys(SCENARIOS)) {
  const a = await hashes(name), b = await hashes(name)
  const diff = Object.keys(a).filter(k => a[k] !== b[k] || !(k in b)).concat(Object.keys(b).filter(k => !(k in a)))
  if (diff.length) { console.error(`check38: ${name} is not deterministic (a prompt holds time or random text): ${diff.join(', ')}`); process.exit(1) }
  Object.assign(now, a)
}
const sorted = o => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
const text = o => JSON.stringify(sorted(o), null, 2) + '\n'
const old = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : null

if (UPDATE) {
  const keys = new Set([...Object.keys(now), ...Object.keys(old || {})])
  const moved = [...keys].filter(k => old?.[k] !== now[k]).sort()
  writeFileSync(MANIFEST, text(now))
  console.log(moved.map(k => `${k in now ? (old && k in old ? 'changed' : 'added') : 'removed'} ${k}`).join('\n'))
  console.log(`check38: wrote ${Object.keys(now).length} keys, ${moved.length} changed`)
  process.exit(0)
}
if (!old) { console.error(`check38: prompt-golden.json is missing. Create it with: ${REGEN}`); process.exit(1) }
const lines = []
for (const k of Object.keys(now)) if (!(k in old)) lines.push(`added ${k}`); else if (old[k] !== now[k]) lines.push(`changed ${k}`)
for (const k of Object.keys(old)) if (!(k in now)) lines.push(`removed ${k}`)
if (lines.length) { console.error(`${lines.join('\n')}\ncheck38: the prompts moved. If intended, review the keys above and run: ${REGEN}`); process.exit(1) }
console.log('check38 ok')
