// solo: true: one opus author builds every part, one fixed-probe validator per part, one fix round (+1), rechecks, one final pass.
import { Run } from './run.mjs'
import assert from 'node:assert'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
const SHA = n => (n + '').padStart(40, 'a')
const free = { total: null, spent: () => 0, remaining: () => Infinity }
const green = { green: true, summary: '12 passed', command: 'npm test', flaky: [] }
const F = (id, severity = 'major', evidence = 'node t.js -> exit 1') => ({ id, severity, kind: 'bug', where: 'x.py:3', issue: `issue ${id}`, evidence })
const ws = (id, extra = {}) => ({ id, repo: '/r/one', featureBranch: 'f', branch: `f--${id}`, model: 'sonnet', brief: `BRIEF-${id}`, gate: 'npm test', files: [`${id}/`], ...extra })
const PROBE_NAMES = ['Hard-rule negatives', 'Paths', 'Fail-open on parsed values', 'Malformed input', 'Vacuous pass', 'Swallowed errors', 'Duplicate rules', 'Contract seam', 'Boundaries', 'Mutation', 'Test integrity', 'Drift', 'Inventory']
const table = (over = {}) => Array.from({ length: 15 }, (_, i) => ({ n: i + 1, name: PROBE_NAMES[i] || `pick ${i - 12}`, status: 'ran', command: `probe ${i + 1}`, result: 'ok', reason: '', ...over[i + 1] }))

function mock(args, sc = {}) {
  const calls = [], batches = [], seen = {}
  const parts = args.workstreams.filter(w => !(args.dropped || []).includes(w.id))
  const partSha = id => SHA(900 - parts.length + 1 + parts.findIndex(w => w.id === id))
  let head = SHA(900)
  const agent = async (p, o) => {
    const L = o.label.replace(/ attempt \d$/, '')
    calls.push({ p, o })
    seen[L] = (seen[L] || 0) + 1
    const own = sc[L]?.(p, seen[L])
    if (own === null) return null
    if (L.startsWith('health ')) return { ok: true, notes: 'git version 2' }
    if (L === 'solo build') return { status: 'done', ok: true, sha: SHA(900), baseSha: SHA(800), parts: parts.map(w => ({ id: w.id, sha: partSha(w.id) })), tests: 't', gateTail: 'gate exit=0', decisions: [{ what: 'd1', why: 'w1' }], questions: [], notes: [], ...own }
    if (/^solo fix r\d$/.test(L)) return { status: 'done', ok: true, sha: head = SHA(950 + +L.at(-1)), tests: 't', gateTail: 'gate exit=0', decisions: [], questions: [], notes: [], answers: [], ...own }
    if (L.endsWith(' probe')) return { sha: partSha(L.split(' ')[0]), gate: green, probes: table(), inventory: [], findings: [], counts: { blocking: 0, minor: 0 }, ...own }
    if (/ recheck r\d$/.test(L)) return { sha: head, gate: green, verified: [], findings: [], counts: { blocking: 0, minor: 0 }, ...own }
    if (L === 'solo final') return { verdict: 'pass', sha: head, gate: green, inventory: [], seams: [], findings: [], counts: { blocking: 0, minor: 0 }, ...own }
    throw new Error('unmocked ' + L)
  }
  const parallel = fs => { batches.push(calls.length); return Promise.all(fs.map(f => f().catch(() => null))) }
  return { agent, parallel, calls, batches }
}
const go = async (args, sc) => {
  const m = mock(args, sc)
  let timer
  const hung = new Promise((_, no) => { timer = setTimeout(() => no(new Error('the run hung')), 2000) })
  const r = await Promise.race([Run(args, m.agent, m.parallel, () => {}, free), hung]).finally(() => clearTimeout(timer))
  return { r, ...m, labels: m.calls.map(c => c.o.label) }
}
const STOP = new Error('stop')
const stop = () => { throw STOP }
// runs workflow.js up to its first log call, as check-args does; the thrown message, or '' when the args pass
const argErr = async a => { try { await Run(structuredClone(a), stop, stop, stop, free) } catch (e) { return e === STOP ? '' : e.message } return '' }
const CA = fileURLToPath(new URL('../check-args.mjs', import.meta.url))
const TMP = mkdtempSync(join(tmpdir(), 'check41-'))
let n = 0
const ca = a => { const f = join(TMP, `a${++n}.json`); writeFileSync(f, JSON.stringify(a)); const r = spawnSync(process.execPath, [CA, f], { encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr } }
const fails = []
const t = async (name, fn) => { try { await fn() } catch (e) { fails.push(`${name}: ${e.message.split('\n')[0]}`) } }
const six = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ws(id))
const DROP = 'use full Hydra (drop solo)'

// ---- args ----
await t('1 a non-boolean solo is rejected, in workflow.js and in check-args', async () => {
  for (const v of ['true', 1, 0, {}, []]) assert.match(await argErr({ solo: v, workstreams: [ws('a')] }), /solo must be a boolean/, JSON.stringify(v))
  const r = ca({ solo: 'yes', workstreams: [ws('a')] })
  assert(r.code === 1 && r.out.includes('solo must be a boolean'), r.out)
  for (const v of [true, false]) assert.equal(await argErr({ solo: v, workstreams: [ws('a')] }), '', `solo ${v}`) })
await t('2 more than 6 parts is refused with one line; 6 is fine', async () => {
  const seven = [...six, ws('g')]
  const e = await argErr({ solo: true, workstreams: seven })
  assert(e.includes(DROP) && !e.includes('\n'), e)
  assert.equal(await argErr({ solo: true, workstreams: six }), '')
  assert.equal(await argErr({ workstreams: seven }), '', 'no limit without solo')
  const r = ca({ solo: true, workstreams: seven })
  assert(r.code === 1 && r.out.includes(DROP), r.out)
  assert.equal(ca({ solo: true, workstreams: six }).code, 0) })
await t('3 parts in 2+ repos (a cross-repo contract) are refused, in workflow.js and in check-args', async () => {
  const two = [ws('a'), ws('b', { repo: '/r/two' })]
  const e = await argErr({ solo: true, workstreams: two })
  assert(e.includes(DROP) && /2 repos/.test(e) && !e.includes('\n'), e)
  assert.equal(await argErr({ workstreams: two }), '', 'two repos without solo')
  assert.equal(await argErr({ solo: true, workstreams: [ws('a'), ws('b', { repo: '/r/one/' })] }), '', 'one repo spelled with a trailing slash')
  const r = ca({ solo: true, workstreams: two })
  assert(r.code === 1 && r.out.includes(DROP), r.out) })
await t('4 solo with stage wholeBranch is refused', async () => {
  assert((await argErr({ solo: true, stage: 'wholeBranch', workstreams: [ws('a')] })).includes(DROP)) })

// ---- flow ----
const busy = {
  'a probe': () => ({ findings: [F('a-P1'), F('a-P2', 'minor'), F('a-P3', 'minor', 'none')], counts: { blocking: 1, minor: 2 } }),
  'a recheck r1': () => ({ verified: ['a-P1', 'a-P2'] }),
}
await t('5 build -> parallel probes, one per part -> fix -> recheck -> final, with the expected types, models and effort', async () => {
  const { r, calls, labels, batches } = await go({ solo: true, workstreams: [ws('a'), ws('b'), ws('c')] }, busy)
  assert.deepEqual(labels, ['solo build', 'a probe', 'b probe', 'c probe', 'solo fix r1', 'a recheck r1', 'solo final'])
  assert(batches.includes(1), 'the probes start together through parallel()')
  const by = L => calls.find(c => c.o.label === L).o
  for (const [L, type] of [['solo build', 'implementer'], ['a probe', 'validator'], ['b probe', 'validator'], ['solo fix r1', 'implementer'], ['a recheck r1', 'validator'], ['solo final', 'validator']])
    assert.deepEqual([by(L).agentType, by(L).model, by(L).effort], [type, 'opus', 'high'], L)
  assert.equal(by('solo build').phase, 'Implement')
  assert.equal(by('solo final').phase, 'Whole-branch')
  assert.equal(r.solo, true)
  assert.equal(r.repos[0].verdict, 'pass')
  assert.equal(r.repos[0].sha, SHA(951))
  assert.equal(r.repos[0].fixRounds, 1)
  assert.deepEqual(r.workstreams.map(w => w.id), ['a', 'b', 'c'])
  assert.equal(r.workstreams[0].probes.length, 15, 'per-part probe table in the result')
  assert.deepEqual(r.workstreams[0].open, ['minor x.py:3: issue a-P3'], 'a minor without a reproducer stays open, unfixed')
  assert(Array.isArray(r.budget.stoppedBy)) })
await t('6 the fixer gets every blocker and every minor with a reproducer; each fix adds a test red before it', async () => {
  const { calls } = await go({ solo: true, workstreams: [ws('a'), ws('b')] }, busy)
  const p = calls.find(c => c.o.label === 'solo fix r1').p
  assert(p.includes('a-P1') && p.includes('a-P2') && !p.includes('a-P3'), 'fix list')
  assert(/test that fails before the fix/.test(p)) })
await t('7 the probe prompt carries all 13 probes, the brief, the decision log and the commit range', async () => {
  const { calls } = await go({ solo: true, decisionLog: '/t/decisions.md', workstreams: [ws('a'), ws('b', { after: ['a'] })] }, {})
  const p = calls.find(c => c.o.label === 'b probe').p
  for (const [i, name] of PROBE_NAMES.entries()) assert(p.includes(`${i + 1}. ${name}`), `probe ${i + 1} ${name}`)
  assert(p.includes('BRIEF-b') && !p.includes('BRIEF-a'), 'its own brief only')
  assert(p.includes('/t/decisions.md') && p.includes('"what":"d1"'), 'the decision log and the author\'s decisions')
  assert(p.includes(`${SHA(899)}..${SHA(900)}`), 'b\'s commit range starts at a\'s commit')
  assert(calls.find(c => c.o.label === 'a probe').p.includes(`${SHA(800)}..${SHA(899)}`), 'a\'s range starts at the build base')
  assert(/plugins\/cache/.test(p) && /git tags/.test(p), 'off-limits') })
await t('8 the build follows after: an ordered part comes after the one it names', async () => {
  const { calls } = await go({ solo: true, workstreams: [ws('b', { after: ['a'] }), ws('a')] }, {})
  const p = calls.find(c => c.o.label === 'solo build').p
  assert(p.indexOf('BRIEF-a') < p.indexOf('BRIEF-b') && p.includes('one commit per part'), 'order') })
await t('9 at most 2 fix rounds, then the still-open findings are reported', async () => {
  const stuck = { 'a probe': () => ({ findings: [F('a-P1')] }), 'a recheck r1': () => ({ findings: [F('a-P1')] }), 'a recheck r2': () => ({ findings: [F('a-P1')] }) }
  const { r, labels } = await go({ solo: true, workstreams: [ws('a')] }, stuck)
  assert.deepEqual(labels, ['solo build', 'a probe', 'solo fix r1', 'a recheck r1', 'solo fix r2', 'a recheck r2', 'solo final'])
  assert.equal(r.repos[0].fixRounds, 2)
  assert.deepEqual(r.workstreams[0].open, ['major x.py:3: issue a-P1'])
  assert.equal(r.repos[0].verdict, 'fail') })
await t('10 a probe with neither a command nor n/a makes the validator result invalid: redone, never kept', async () => {
  const gap = table({ 4: { command: '', status: 'ran' } })
  const { r, calls } = await go({ solo: true, workstreams: [ws('a')] }, { 'a probe': (p, k) => k === 1 ? { probes: gap, findings: [] } : {} })
  const again = calls.find(c => c.o.label === 'a probe attempt 2')
  assert(again && /invalid/.test(again.p) && /probe\(s\) 4\b/.test(again.p), 'a second attempt names the gap')
  assert.equal(r.workstreams[0].probes[3].command, 'probe 4', 'the valid result is the one kept')
  const missing = table(); missing.splice(12, 1)
  const na = table({ 5: { status: 'n/a', command: '', reason: 'no input' } })
  const o = await go({ solo: true, workstreams: [ws('a')] }, { 'a probe': () => ({ probes: missing }) })
  assert.equal(o.calls.filter(c => c.o.label.startsWith('a probe')).length, 3, 'a missing probe is invalid too')
  assert.equal(o.r.repos[0].verdict, 'fail')
  assert(o.r.workstreams[0].escalations.some(e => /a probe/.test(e)), 'the part says its probe never returned a valid result')
  const ok = await go({ solo: true, workstreams: [ws('a')] }, { 'a probe': () => ({ probes: na }) })
  assert.equal(ok.calls.filter(c => c.o.label.startsWith('a probe')).length, 1, 'n/a with a reason is an answer') })
await t('11 a clean probe pass goes straight to the final pass', async () => {
  const { labels } = await go({ solo: true, workstreams: [ws('a'), ws('b')] }, {})
  assert.deepEqual(labels, ['solo build', 'a probe', 'b probe', 'solo final']) })
await t('12 the final pass: gate, inventory across every part, cross-part seams with the real producer and consumer', async () => {
  const { calls, r } = await go({ solo: true, workstreams: [ws('a'), ws('b')] }, { 'solo final': () => ({ verdict: 'fail', findings: [F('F-1')] }) })
  const p = calls.find(c => c.o.label === 'solo final').p
  assert(p.includes('BRIEF-a') && p.includes('BRIEF-b') && /Inventory/.test(p) && /real producer/.test(p) && p.includes('gate exit'))
  assert.equal(r.repos[0].verdict, 'fail')
  assert(r.repos[0].open.includes('major x.py:3: issue F-1')) })
await t('13 a dead build stops the run before any probe', async () => {
  const { r, labels } = await go({ solo: true, workstreams: [ws('a')] }, { 'solo build': () => null })
  assert(!labels.some(L => L.endsWith('probe')), labels.join())
  assert(r.repos[0].escalations.some(e => /solo build/.test(e)), 'the stop names the build')
  assert.equal(r.repos[0].verdict, 'fail') })
await t('14 a short token budget stops before the probes and is reported', async () => {
  const m = mock({ solo: true, workstreams: [ws('a')] })
  const r = await Run({ solo: true, tokenBudget: 10, workstreams: [ws('a')] }, m.agent, m.parallel, () => {}, free)
  assert.deepEqual(m.calls.map(c => c.o.label), ['solo build'])
  assert(r.budget.stoppedBy.includes('solo probes'), JSON.stringify(r.budget)) })

await t('16 a probe of another commit than its part\'s is not kept: the part stays unprobed and the run fails', async () => {
  const { r } = await go({ solo: true, workstreams: [ws('a')] }, { 'a probe': () => ({ sha: SHA(123) }) })
  assert(r.workstreams[0].escalations.some(e => e.includes(`saw ${SHA(123)}`)), JSON.stringify(r.workstreams[0].escalations))
  assert.equal(r.workstreams[0].probes.length, 0)
  assert.equal(r.repos[0].verdict, 'fail') })

// ---- non-solo runs unchanged ----
await t('15 solo false runs the same calls, byte for byte, as solo absent', async () => {
  const { Run: R } = await import('./run.mjs')
  const record = async a => { const cs = []; const ag = async (p, o) => { cs.push([p, JSON.stringify(o)]); return null }; await R(a, ag, fs => Promise.all(fs.map(f => f().catch(() => null))), () => {}, free); return cs }
  const base = { cycles: 1, workstreams: [ws('a'), ws('b', { repo: '/r/two' })] }
  const off = await record({ ...base, solo: false }), unset = await record(base)
  assert(unset.length > 3 && unset[0][1].includes('"label":"a implement"'), 'the full flow ran')
  assert.deepEqual(off, unset) })

rmSync(TMP, { recursive: true, force: true })
if (fails.length) { console.error(fails.join('\n')); process.exit(1) }
console.log('check41 ok')
