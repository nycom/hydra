// 0.4.21: D1 the coordinator keeps carryForward in a run-dir state file; D2 an authorised test edit names its kind; D15 a discarded review keeps its findings; D20 the merge subject takes commitPrefix; D25 pins do not call an unread tip 'nothing merged'; D8 the questions doc pushes a pending question to the phone.
// Every scenario fails against the 0.4.20 script except the ones marked (control).
import { Run } from './run.mjs'
import assert from 'node:assert'
import { core, refs } from './skill-text.mjs'
const SHA = n => (n + '').padStart(40, 'a')
const parallel = fs => Promise.all(fs.map(f => f().catch(() => null)))
const free = { total: null, spent: () => 0, remaining: () => Infinity }
const green = { green: true, summary: '12 passed', command: 'npm test', flaky: [] }
const push = { status: 'done', ok: true, tests: 't', gateTail: 'OK\ngate exit=0', sharedEdits: [], decisions: [], questions: [], notes: [] }
const F = (id, where = 'a/x.py:3', severity = 'major', kind = 'bug') => ({ id, severity, kind, where, issue: `issue ${id}`, evidence: 'test t1 red' })
const ROW = { file: 'README.md', intent: 'add the row | `a(x)` | Returns x. | after the b row; nothing else changes' }
const Q = q => ({ q, options: ['keep the row', 'extend the row'], default: 'keep the row' })
const ws = (id, extra = {}) => ({ id, repo: '/r/one', featureBranch: 'f', branch: `f--${id}`, model: 'sonnet', lite: false, brief: `brief ${id}`, gate: 'npm test', files: [`${id}/`], ...extra })
const BASE = SHA(500), DOC = SHA(900), FIX = SHA(901)
// sc[label](prompt, k) overrides a step's k-th attempt; null = the agent died
const go = async (args, sc = {}, per = 0) => {
  const logs = []
  const prompts = {}, all = {}, opts = {}, order = [], head = {}
  let tip = BASE, n = 0, spent = 0
  const agent = async (p, o) => {
    const L = o.label.replace(/ attempt \d$/, ''), id = L.split(' ')[0]
    prompts[L] = p; (all[L] ||= []).push(p); opts[o.label] = o; order.push(o.label); spent += per
    const own = sc[L]?.(p, all[L].length)
    if (own === null) return null
    if (L.startsWith('health ')) return { ok: true, notes: 'git version 2', ...own }
    if (L.endsWith(' state')) return { featureSha: tip, workstreams: [], ...own }
    if (L.endsWith(' implement') || / fix c\d$/.test(L)) { const r = { ...push, sha: SHA(200 + ++n), answers: [], ...own }; head[id] = r.sha; return r }
    if (/ review c\d$/.test(L)) return { headSha: head[id], findings: [], ...own }
    if (/ validate c\d$/.test(L)) return { headSha: head[id], gate: green, evidence: 'e', verified: [], open: [], questions: [], ...own }
    if (L.endsWith(' merge')) return { ...push, sha: tip, preMergeSha: SHA(40), baseAtMerge: SHA(41), ...own }
    if (/ fix r\d$/.test(L)) { const r = { ...push, sha: SHA(700 + ++n), answers: [], ...own }; tip = r.sha; return r }
    if (L.endsWith(' docs')) return { baseSha: tip, sha: DOC, files: ['README.md'], prBody: false, ok: true, tests: 't', notes: [], ...own }
    if (L.endsWith(' docs validate')) return { verdict: 'pass', sections: 's', sha: DOC, tests: 't', gate: green, findings: [], ...own }
    if (L.endsWith(' docs fix')) return { baseSha: DOC, sha: FIX, files: ['README.md'], prBody: false, ok: true, tests: 't', notes: [], ...own }
    if (L.endsWith(' docs revalidate')) return { verdict: 'pass', sections: 's', sha: FIX, tests: 't', gate: green, findings: [], ...own }
    if (L.endsWith(' review')) return { headSha: tip, findings: [], seams: 'none', ...own }
    if (/ (validate|recheck r\d)$/.test(L)) return { verdict: 'pass', sections: 's', sha: tip, tests: 't', gate: green, findings: [], verified: [], questions: [], ...own }
    if (L.endsWith(' promote')) return { ok: true, sha: (p.match(/ to ([0-9a-f]{40})\./) || [])[1], notes: [], ...own }
    throw new Error('unmocked ' + L)
  }
  let timer
  const hung = new Promise((_, no) => { timer = setTimeout(() => no(new Error('the run hung')), 2000) })
  const r = await Promise.race([Run(args, agent, parallel, m => logs.push(String(m)), { ...free, spent: () => spent }), hung]).finally(() => clearTimeout(timer))
  return { logs, r, one: r.repos[0], a: r.workstreams[0], prompts, all, opts, order, ran: L => order.filter(l => l.replace(/ attempt \d$/, '') === L) }
}
const fails = []
const t = async (name, fn) => { try { await fn() } catch (e) { fails.push(`${name}: ${e.message.split('\n').slice(0, 8).join(' ')}`) } }
const ONE = { cycles: 1, workstreams: [ws('a')] }

// ---- D1 coordinator state file ----
await t('D1.1 SKILL.md has the coordinator write carryForward to <run dir>/state.json after every return', () => {
  assert(core.includes('<run dir>/state.json'), 'state.json named')
  assert(/after every return that carries it[^]{0,300}state\.json/.test(core), 'written after every return')
  assert(refs['questions-and-resume.md'].includes('<run dir>/state.json'), 'reference names the file') })
await t('D1.2 a resume without carryForward logs where to take it from', async () => {
  const { logs } = await go({ ...ONE, resume: 'wf_x' })
  assert(logs.some(l => l.includes('without carryForward') && l.includes('state.json')), logs.join('|')) })
await t('D1.3 (control) a 0.4.20-shaped carryForward still loads and runs', async () => {
  const carryForward = { call: 1, workstreams: { a: { handed: [], open: [], findings: [] } }, repos: { '/r/one': { shared: [], passed: null } } }
  const { logs, r } = await go({ ...ONE, resume: 'wf_x', carryForward })
  assert(r && !logs.some(l => l.includes('without carryForward'))) })

// ---- D2 authorised test edit names its kind ----
const dargs = d => ({ cycles: 1, resume: 'run-4', workstreams: [ws('a')], ...(d && { decisions: d }) })
const dstate = { 'a state': () => ({ workstreams: [{ id: 'a', head: SHA(200), merged: false }] }) }
await t('D2.1 a decisions re-run names the kinds and makes an edit that names no kind a values edit', async () => {
  const { prompts } = await go(dargs({ a: 'edit the test to half up' }), dstate)
  for (const L of ['a implement', 'a review c1', 'a validate c1']) {
    const p = prompts[L]
    assert(p.includes('authorised test edit: <path> (<kind>)'), L + ' kind format')
    assert(/`values`/.test(p) && /`rename`/.test(p) && /`delete`/.test(p) && /`skip`/.test(p), L + ' four kinds')
    // an answer that names no kind (the S20 answer) is a values edit: a rename, delete or skip needs the answer to say so
    assert(/rename, delete or skip only when the answer itself says so/.test(p) && /any other test edit it authorises is `values`/.test(p), L + ' values by default') } })
await t('D2.2 (control) a run without decisions carries none of it', async () => {
  const { all } = await go(ONE)
  for (const [L, ps] of Object.entries(all)) for (const p of ps) assert(!/authorised test edit|only when the answer itself says so/.test(p), L) })
await t('D2.3 the decisions row in questions-and-resume.md names the kinds', () => {
  assert(/authorised test edit: <path> \(<kind>\)/.test(refs['questions-and-resume.md']) && /only when the answer itself says so/.test(refs['questions-and-resume.md']) && /`skip`/.test(refs['questions-and-resume.md'])) })

// ---- D15 a review discarded for a headSha mismatch keeps its findings ----
const MIS = /review c1 saw .+, the author pushed /
await t('D15.1 a mismatched review is not merged, escalates as before, and its findings stay open in the ledger and carryForward', async () => {
  const { a, r } = await go(ONE, { 'a review c1': () => ({ headSha: 'b'.repeat(40), findings: [F('c1-F1')] }) })
  assert(!a.merged && a.escalations.some(e => MIS.test(e) && e.endsWith('; NOT merged')), JSON.stringify(a.escalations))
  const e = a.findings.find(x => x.id === 'c1-F1')
  assert(e && e.status === 'open' && e.stage === 'review', JSON.stringify(a.findings))
  assert(r.carryForward.workstreams.a.findings.some(x => x.id === 'c1-F1' && x.status === 'open'), 'carryForward') })
await t('D15.2 a resume with that carryForward hands the open finding to the restarted review c1', async () => {
  const first = await go(ONE, { 'a review c1': () => ({ headSha: 'b'.repeat(40), findings: [F('c1-F1')] }) })
  const { prompts } = await go({ ...ONE, resume: 'run-4', carryForward: first.r.carryForward }, dstate)
  assert(prompts['a review c1'].includes('p:c1-F1'), prompts['a review c1']) })
await t('D15.3 (control) a matching headSha merges and keeps no stop text', async () => {
  const { a } = await go(ONE, { 'a review c1': () => ({ findings: [] }) })
  assert(a.merged && !a.escalations.some(e => MIS.test(e)), JSON.stringify(a.escalations)) })

// ---- D20 the merge commit subject takes repos[].commitPrefix ----
await t('D20.1 a repo commitPrefix starts the workstream merge commit subject', async () => {
  const { prompts } = await go({ ...ONE, repos: [{ repo: '/r/one', commitPrefix: 'chore: ' }] })
  assert(prompts['a merge'].includes('-m "chore: Merge f--a into f"'), prompts['a merge']) })
await t('D20.2 (control) without commitPrefix the merge subject is unchanged', async () => {
  const { prompts } = await go(ONE)
  assert(prompts['a merge'].includes('-m "Merge f--a into f"'), prompts['a merge']) })
await t('D20.3 args-and-sizing.md says the prefix also starts the merge commit subject', () => {
  assert(!refs['args-and-sizing.md'].includes('the merge commit subject is unchanged'), 'old text')
  assert(/commitPrefix[^\n]*merge commit subject/.test(refs['args-and-sizing.md'])) })

// ---- D25 pins: an unread tip is not 'nothing merged' ----
const DRIFT = { cycles: 1, decisionLog: '/t/decisions.md', workstreams: [ws('a')] }
await t('D25.1 a merged workstream whose whole-branch pass died is pinned as not read, not as nothing merged', async () => {
  const { a, prompts } = await go(DRIFT, { 'one review': () => null, 'one validate': () => null })
  assert(a.merged && prompts.drift, 'a merged and drift ran')
  assert(!prompts.drift.includes('= nothing merged'), prompts.drift)
  assert(prompts.drift.includes('/r/one @ f = not read: the whole-branch pass ended early; read ') && prompts.drift.includes('origin/f'), prompts.drift) })
await t('D25.2 (control) a repo where nothing merged still says nothing merged', async () => {
  // a second repo that merges keeps the drift audit running
  const { a, prompts } = await go({ ...DRIFT, workstreams: [ws('a'), ws('b', { repo: '/r/two' })] }, { 'a review c1': () => ({ headSha: 'b'.repeat(40), findings: [F('c1-F1')] }) })
  assert(!a.merged && prompts.drift, 'a not merged and drift ran')
  assert(prompts.drift.includes('/r/one @ f = nothing merged'), prompts.drift) })
await t('D25.3 (control) a set sha is pinned as before', async () => {
  const { prompts } = await go(DRIFT)
  assert(/\/r\/one @ f = [0-9a-f]{40} /.test(prompts.drift), prompts.drift) })

// ---- D8 phone push on a pause or block ----
await t('D8.1 the questions doc names PushNotification, keeps AskUserQuestion, mentions Remote Control', async () => {
  const q = refs['questions-and-resume.md']
  assert(q.includes('PushNotification'), 'PushNotification named')
  assert(/AskUserQuestion[^.]*(stays|still)[^.]*answer|answer[^.]*AskUserQuestion/i.test(q.slice(q.indexOf('PushNotification') - 400, q.indexOf('PushNotification') + 900)), 'AskUserQuestion stays the answer path')
  assert(q.includes('Remote Control'), 'Remote Control mentioned') })
await t('D8.2 (control) SKILL.md does not mention PushNotification', async () => {
  assert(!core.includes('PushNotification')) })

if (fails.length) { console.error(fails.join('\n')); process.exit(1) }
console.log('0.4.21 checks ok')
