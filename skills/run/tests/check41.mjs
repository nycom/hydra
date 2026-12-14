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

const ROW = { item: 'done-when 1', source: 'brief a', where: 'a/x.js:3', command: 'node a/x.js', result: 'exit 0', seamRan: 'n/a' }
// counts follow the findings unless a test sets them
const counted = r => ({ ...r, counts: r.counts ?? { blocking: r.findings.filter(f => f.severity !== 'minor').length, minor: r.findings.filter(f => f.severity === 'minor').length } })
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
    if (L.endsWith(' probe')) return counted({ sha: partSha(L.split(' ')[0]), gate: green, probes: table(), inventory: [ROW], findings: [], ...own })
    if (/ recheck r\d$/.test(L)) return counted({ sha: head, gate: green, verified: [], findings: [], ...own })
    if (L === 'solo final') return counted({ verdict: 'pass', sections: 's', sha: head, gate: green, inventory: [ROW], seams: [], findings: [], ...own })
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
  const na = table({ 5: { status: 'n/a', command: '', reason: 'the part takes no input' } })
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

// ---- fail-closed paths ----
const tries = (calls, L) => calls.filter(c => c.o.label.replace(/ attempt \d$/, '') === L).length
const verdictOf = async (args, sc) => (await go(args, sc)).r.repos[0].verdict
await t('17 placeholder probe tables are invalid: every attempt redone, the part unprobed', async () => {
  const bad = {
    'ran with command none': table(Object.fromEntries([...Array(15)].map((_, i) => [i + 1, { command: 'none', result: 'exit 0' }]))),
    'ran with result n/a': table({ 3: { result: 'n/a' } }),
    'ran without a result': table({ 3: { result: '' } }),
    'n/a with a dash': table({ 5: { status: 'n/a', command: '', result: '', reason: '-' } }),
    'n/a with an unrun word': table({ 5: { status: 'n/a', command: '', result: '', reason: 'skipped for now ok' } }),
    'n/a on probe 11': table({ 11: { status: 'n/a', command: '', result: '', reason: 'no tests were changed here' } }),
    'n/a on probe 12': table({ 12: { status: 'n/a', command: '', result: '', reason: 'no behaviour was changed here' } }),
    'n/a on probe 13': table({ 13: { status: 'n/a', command: '', result: '', reason: 'the brief lists no done-when items' } }),
    'probe 15 missing': table().slice(0, 14),
    'probe 14 missing': table().filter(p => p.n !== 14),
  }
  for (const [name, probes] of Object.entries(bad)) {
    const { calls, r } = await go({ solo: true, workstreams: [ws('a')] }, { 'a probe': () => ({ probes }) })
    assert.equal(tries(calls, 'a probe'), 3, name)
    assert.equal(r.repos[0].verdict, 'fail', name) }
  for (const [name, own] of Object.entries({ 'empty inventory': { inventory: [] }, 'counts off': { findings: [F('a-P1', 'minor')], counts: { blocking: 0, minor: 0 } } })) {
    const { calls } = await go({ solo: true, workstreams: [ws('a')] }, { 'a probe': () => own })
    assert.equal(tries(calls, 'a probe'), 3, name) } })
await t('18 n/a probes are counted in the part notes', async () => {
  const { r } = await go({ solo: true, workstreams: [ws('a')] }, { 'a probe': () => ({ probes: table({ 2: { status: 'n/a', command: '', result: '', reason: 'the part reads no paths' } }) }) })
  assert(r.workstreams[0].notes.some(x => /1 probe n\/a: 2 \(the part reads no paths\)/.test(x)), JSON.stringify(r.workstreams[0].notes)) })
await t('19 counts must match the findings at the recheck and the final pass too', async () => {
  const off = { findings: [F('x', 'minor')], counts: { blocking: 1, minor: 0 } }
  const a = await go({ solo: true, workstreams: [ws('a')] }, { ...busy, 'a recheck r1': () => ({ verified: ['a-P1', 'a-P2'], ...off }) })
  assert.equal(tries(a.calls, 'a recheck r1'), 3)
  const b = await go({ solo: true, workstreams: [ws('a')] }, { 'solo final': () => off })
  assert.equal(tries(b.calls, 'solo final'), 3) })
await t('20 the author\'s decisions are claims to grill, never authority', async () => {
  const { calls } = await go({ solo: true, decisionLog: '/t/decisions.md', workstreams: [ws('a')] }, busy)
  for (const L of ['a probe', 'a recheck r1', 'solo final']) {
    const p = calls.find(c => c.o.label === L).p
    assert(/claims to grill/.test(p) && /only the brief and the user's decision log \/t\/decisions\.md authorise behaviour/.test(p) && /drift candidate/.test(p) && !/this build's decision log/.test(p), L) } })
await t('21 solo validators: a regen diff is a stale generated file, a finding', async () => {
  const { calls } = await go({ solo: true, workstreams: [ws('a')], repos: [{ repo: '/r/one', regen: 'npm run gen' }] }, busy)
  for (const L of ['a probe', 'a recheck r1', 'solo final']) {
    const p = calls.find(c => c.o.label === L).p
    assert(p.includes('npm run gen') && /stale generated file/.test(p) && !/are expected \(generated files are rebuilt at merge\)/.test(p), L) } })
await t('22 solo refuses what it has no step for, with one line each', async () => {
  for (const [k, a] of Object.entries({
    humanCheck: { workstreams: [ws('a', { humanCheck: 'look at it' })] }, humanChecks: { humanChecks: {}, workstreams: [ws('a')] },
    docsRepos: { docsRepos: [], workstreams: [ws('a')] }, carryForward: { carryForward: {}, resume: 'r1', workstreams: [ws('a')] }, resume: { resume: 'r1', workstreams: [ws('a')] },
    'repos[].reviewSharedEdits': { repos: [{ repo: '/r/one', reviewSharedEdits: true }], workstreams: [ws('a')] }, 'repos[].commitPrefix': { repos: [{ repo: '/r/one', commitPrefix: 'x: ' }], workstreams: [ws('a')] } })) {
    const e = await argErr({ solo: true, ...a })
    assert(e.includes(k) && e.includes(DROP) && !e.includes('\n'), `${k}: ${e}`) }
  for (const a of [{ cycles: 3, maxCycles: 5, wbRounds: 0, wbReviewModel: 'opus', workstreams: [ws('a', { model: 'opus', reviewModel: 'opus', lite: true, quickGate: 'npm t' })] }, { repos: [{ repo: '/r/one', reviewSharedEdits: false }], workstreams: [ws('a')] }])
    assert.equal(await argErr({ solo: true, ...a }), '', JSON.stringify(a)) })
await t('23 a red gate is a blocker at the probe, the recheck and the final pass', async () => {
  const red = { ...green, green: false, summary: '1 failed' }
  const p = await go({ solo: true, workstreams: [ws('a')] }, { 'a probe': () => ({ gate: red }) })
  assert(p.calls.find(c => c.o.label === 'solo fix r1').p.includes('a-G'), 'probe gate')
  const re = await go({ solo: true, workstreams: [ws('a')] }, { ...busy, 'a recheck r1': () => ({ verified: ['a-P1', 'a-P2'], gate: red }), 'a recheck r2': () => ({ gate: red }) })
  assert(re.r.workstreams[0].open.some(x => x.startsWith('critical gate')) && re.r.repos[0].verdict === 'fail', 'recheck gate')
  assert.equal(await verdictOf({ solo: true, workstreams: [ws('a')] }, { 'solo final': () => ({ gate: red }) }), 'fail', 'final gate') })
await t('24 a recheck or final pass of another commit is not kept', async () => {
  const re = await go({ solo: true, workstreams: [ws('a')] }, { ...busy, 'a recheck r1': () => ({ sha: SHA(7), verified: ['a-P1', 'a-P2'] }), 'a recheck r2': () => ({ sha: SHA(7), verified: ['a-P1', 'a-P2'] }) })
  assert(re.r.workstreams[0].escalations.some(e => e.includes(`saw ${SHA(7)}`)) && re.r.repos[0].verdict === 'fail', 'recheck')
  const fin = await go({ solo: true, workstreams: [ws('a')] }, { 'solo final': () => ({ sha: SHA(7) }) })
  assert(fin.r.repos[0].escalations.some(e => e.includes(`saw ${SHA(7)}`)) && fin.r.repos[0].verdict === 'fail', 'final') })
await t('25 the reserve is checked before each fix round and the final pass', async () => {
  let spent = 0
  const tight = { total: null, spent: () => spent, remaining: () => Infinity }
  const m = mock({ solo: true, workstreams: [ws('a')] }, { 'a probe': () => { spent = 50; return { findings: [F('a-P1')] } } })
  const r = await Run({ solo: true, tokenBudget: 600_040, workstreams: [ws('a')] }, m.agent, m.parallel, () => {}, tight)
  assert.deepEqual(m.calls.map(c => c.o.label), ['solo build', 'a probe'])
  assert(r.budget.stoppedBy.includes('solo fix r1') && r.budget.stoppedBy.includes('solo final') && r.repos[0].verdict === 'fail', JSON.stringify(r.budget)) })
await t('26 a sent finding neither verified nor raised again stays open, blocker or minor', async () => {
  const { r } = await go({ solo: true, workstreams: [ws('a')] }, { ...busy, 'a recheck r1': () => ({}), 'a recheck r2': () => ({}) })
  assert.deepEqual(r.workstreams[0].open.sort(), ['major x.py:3: issue a-P1', 'minor x.py:3: issue a-P2', 'minor x.py:3: issue a-P3'])
  assert.deepEqual(r.workstreams[0].findings.filter(e => e.status === 'open').map(e => e.id).sort(), ['a-P1', 'a-P2', 'a-P3']) })
await t('27 any escalation fails the run, and a failed fix round skips the final pass', async () => {
  const dead = await go({ solo: true, workstreams: [ws('a')] }, { 'a probe': () => ({ findings: [F('a-P1')] }), 'solo fix r1': () => null })
  assert(!dead.labels.includes('solo final') && dead.r.repos[0].verdict === 'fail' && dead.r.repos[0].escalations.some(e => /final pass skipped/.test(e)), dead.labels.join())
  const blocked = await go({ solo: true, workstreams: [ws('a')] }, { 'a probe': () => ({ findings: [F('a-P1')] }), 'solo fix r1': () => ({ status: 'blocked', ok: false }) })
  assert(!blocked.labels.includes('solo final') && blocked.r.repos[0].verdict === 'fail', 'blocked fix')
  const deadRe = await go({ solo: true, workstreams: [ws('a'), ws('b')] }, { 'a probe': () => ({ findings: [F('a-P1')] }), 'a recheck r1': () => null, 'a recheck r2': () => null })
  assert(deadRe.r.repos[0].verdict === 'fail' && deadRe.r.workstreams[0].escalations.length, 'a dead recheck') })
await t('28 a dead recheck r1, then r2 verifying everything: no stale escalation, nothing sent to the fixer again', async () => {
  const { r, labels, calls } = await go({ solo: true, workstreams: [ws('a')] }, { 'a probe': () => ({ findings: [F('a-P1')] }), 'solo fix r1': () => ({ answers: [{ id: 'a-P1', action: 'fixed', note: 'test t1' }] }), 'a recheck r1': () => null, 'a recheck r2': () => ({ verified: ['a-P1'] }) })
  assert(!labels.includes('solo fix r2'), labels.join())
  assert(calls.find(c => c.o.label === 'a recheck r2').p.includes('a-P1'), 'r2 rechecks the finding')
  assert.deepEqual([r.repos[0].verdict, r.workstreams[0].escalations, r.repos[0].fixRounds], ['pass', [], 1]) })
await t('29 a build that is not done, not ok or not whole stops before any probe', async () => {
  const cases = {
    blocked: { status: 'blocked', questions: [{ q: 'which?', options: ['x', 'y'], default: 'x' }] }, 'not ok': { ok: false },
    'a part without a commit': { parts: [{ id: 'a', sha: SHA(899) }] }, 'the first part without a commit': { parts: [{ id: 'b', sha: SHA(900) }] }, 'a short base': { baseSha: 'abc' },
    'a head past the last part': { sha: SHA(901) }, 'two parts on one commit': { parts: [{ id: 'a', sha: SHA(900) }, { id: 'b', sha: SHA(900) }] },
  }
  for (const [name, own] of Object.entries(cases)) {
    const { r, labels } = await go({ solo: true, workstreams: [ws('a'), ws('b')] }, { 'solo build': () => own })
    assert(!labels.some(L => L.endsWith('probe')) && r.repos[0].verdict === 'fail' && r.repos[0].escalations.length === 1, `${name}: ${labels.join()}`)
    if (name === 'blocked') assert.equal(r.questions[0].q, 'which?') } })
await t('30 a dropped part is not built, probed or reported as a part', async () => {
  const { r, labels, calls } = await go({ solo: true, dropped: ['b'], workstreams: [ws('a'), ws('b')] }, {})
  assert(!calls[0].p.includes('BRIEF-b') && !labels.includes('b probe'), labels.join())
  assert.deepEqual([r.dropped, r.workstreams.map(w => w.id)], [['b'], ['a']]) })
await t('31 the key prompt text: build, probe, recheck', async () => {
  const { calls } = await go({ solo: true, workstreams: [ws('a')] }, busy)
  const p = L => calls.find(c => c.o.label === L).p
  assert(p('solo build').includes('Never commit on a red gate') && p('solo build').includes('gate exit=$?'), 'build')
  assert(p('a probe').includes('Answer every probe below') && p('a probe').includes('No commits, no pushes'), 'probe')
  for (const x of ['Each fix adds a test that fails before the fix', 'Findings on this part sent to the fixer', '"a-P1"', 'Siblings:', 'the test must go red']) assert(p('a recheck r1').includes(x), `recheck: ${x}`) })
await t('32 a verified escalated blocker holds the run, with its question, as in full Hydra', async () => {
  const { r, labels } = await go({ solo: true, workstreams: [ws('a')] }, { 'a probe': () => ({ findings: [F('a-P1')] }), 'solo fix r1': () => ({ answers: [{ id: 'a-P1', action: 'escalated', note: 'the brief forbids it' }] }), 'a recheck r1': () => ({ verified: ['a-P1'] }) })
  assert(r.repos[0].verdict === 'fail' && r.workstreams[0].open.includes('major x.py:3: issue a-P1') && r.questions.some(q => q.q.startsWith('a-P1')), JSON.stringify([r.repos[0].verdict, r.workstreams[0].open, r.questions]))
  assert(!labels.includes('solo fix r2'), 'the user\'s call is never sent to the fixer again') })
await t('33 solo fix and build prompts: a block stops the solo run, never continues on defaults', async () => {
  const { calls } = await go({ solo: true, workstreams: [ws('a')] }, busy)
  for (const L of ['solo build', 'solo fix r1']) { const p = calls.find(c => c.o.label === L).p; assert(/any block stops the solo run/.test(p) && !/the run continues with the defaults/.test(p), L) } })

await t('34 a final verdict fail fails the run, even with no finding', async () => {
  assert.equal(await verdictOf({ solo: true, workstreams: [ws('a')] }, { 'solo final': () => ({ verdict: 'fail' }) }), 'fail') })

// ---- non-solo runs unchanged ----
// a smoke check only: check38's prompt-golden manifest is the real proof that runs without solo did not move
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
