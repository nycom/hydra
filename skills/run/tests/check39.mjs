// 0.4.23: a crashed workstream keeps its partial state (D34); a repo question about <ws>:<id> is dropped when that workstream already asks about <id> (D45).
// Every scenario fails against the 0.4.22 script except the ones marked (control) or (guard); a guard pins a case a too-wide dedupe would break.
import { Run } from './run.mjs'
import assert from 'node:assert'
const SHA = n => (n + '').padStart(40, 'a')
const parallel = fs => Promise.all(fs.map(f => f().catch(() => null)))
const free = { total: null, spent: () => 0, remaining: () => Infinity }
const green = { green: true, summary: '12 passed', command: 'npm test', flaky: [] }
const push = { status: 'done', ok: true, tests: 't', gateTail: 'OK\ngate exit=0', sharedEdits: [], decisions: [], questions: [], notes: [] }
const F = (id, severity = 'major', where = 'a/x.py:3') => ({ id, severity, kind: 'bug', where, issue: `issue ${id}`, evidence: 'test t1 red' })
const Q = q => ({ q, options: ['keep the brief as is', 'change the brief'], default: 'keep the brief as is' })
const ws = (id, extra = {}) => ({ id, repo: '/r/one', featureBranch: 'f', branch: `f--${id}`, model: 'sonnet', lite: false, brief: `brief ${id}`, gate: 'npm test', ...extra })
const go = async (args, sc = {}) => {
  const all = {}, order = [], head = {}, tip = {}
  let n = 0
  const agent = async (p, o) => {
    const L = o.label.replace(/ attempt \d$/, ''), id = L.split(' ')[0]
    const repo = args.workstreams.find(w => w.id === id)?.repo || `/r/${id}`
    ;(all[L] ||= []).push(p); order.push(L)
    const own = sc[L]?.(p, all[L].length)
    if (own === null) return null
    tip[repo] ||= SHA(500 + repo.length)
    if (L.endsWith(' implement') || / fix c\d$/.test(L)) { const r = { ...push, sha: SHA(200 + ++n), answers: [], ...own }; head[id] = r.sha; return r }
    if (/ review c\d$/.test(L)) return { headSha: head[id], findings: [], ...own }
    if (/ validate c\d$/.test(L)) return { headSha: head[id], gate: green, evidence: 'e', verified: [], open: [], questions: [], ...own }
    if (L.endsWith(' merge')) return { ...push, sha: tip[repo], preMergeSha: SHA(40), baseAtMerge: SHA(41), ...own }
    if (/ shared check m\d+$/.test(L)) return { verdict: 'pass', sections: 's', sha: tip[repo], tests: 't', gate: green, findings: [], ...own }
    if (/ fix r\d$/.test(L)) { const r = { ...push, sha: SHA(700 + ++n), answers: [], ...own }; tip[repo] = r.sha; return r }
    if (L.endsWith(' promote')) return { ok: true, sha: (p.match(/ to ([0-9a-f]{40})\./) || [])[1], notes: [], ...own }
    if (L.endsWith(' docs')) return { baseSha: tip[repo], sha: '', files: [], prBody: false, ok: true, tests: 't', notes: [], ...own }
    if (L.endsWith(' review')) return { headSha: tip[repo], findings: [], seams: 'none', ...own }
    if (/ (validate|recheck r\d)$/.test(L)) return { verdict: 'pass', sections: 's', sha: tip[repo], tests: 't', gate: green, findings: [], verified: [], questions: [], ...own }
    if (L === 'contracts') return { verdict: 'pass', sections: 's', findings: [], ...own }
    throw new Error('unmocked ' + L)
  }
  const r = await Run(args, agent, parallel, () => {}, free)
  return { r, all, order }
}
const fails = []
const t = async (name, fn) => { try { await fn() } catch (e) { fails.push(`${name}: ${e.message.split('\n').slice(0, 8).join(' ')}`) } }
const W = (r, id) => r.workstreams.find(w => w.id === id)
const boom = () => { throw new Error('boom') }
const NOTRUN_KEYS = ['id', 'branch', 'merged', 'open', 'questions', 'notes', 'escalations', 'findings']
const edit = { file: 'shared/s.txt', intent: 'register the module' }

// ---- D34. a crashed workstream keeps what it had ----
const sharing = { cycles: 1, workstreams: [ws('a'), ws('b', { after: ['a'] })], repos: [{ repo: '/r/one', reviewSharedEdits: true }] }
await t('D34a a crash after the merge landed (its bookkeeping throws): merged, status crashed, state kept, the after dependent runs', async () => {
  const { r, order } = await go(sharing, {
    'a implement': () => ({ sharedEdits: 'x', questions: [Q('c1-F1: keep the clause?')] }),
    'a review c1': () => ({ findings: [F('c1-F1', 'minor')] }),
  })
  const a = W(r, 'a'), b = W(r, 'b')
  assert.equal(a.merged, true, JSON.stringify(a))
  assert.equal(a.status, 'crashed')
  assert(a.findings.some(f => f.id === 'c1-F1'), JSON.stringify(a.findings))
  assert.deepEqual(a.questions.map(q => q.q), ['c1-F1: keep the clause?'])
  assert(/^crashed: /.test(a.escalations.at(-1)), JSON.stringify(a.escalations))
  for (const k of NOTRUN_KEYS) assert(k in a, `key ${k}`)
  assert(order.includes('b implement'), 'the dependent ran')
  assert(!b.escalations.some(e => /NOT started/.test(e)), JSON.stringify(b.escalations))
  assert(r.carryForward.workstreams.a.findings.some(f => f.id === 'c1-F1'), JSON.stringify(r.carryForward.workstreams.a)) })

await t('D34g a shared-edits validator that throws reads as a death: the unchecked critical stays open and the pass does not pass', async () => {
  const { r, order } = await go(sharing, { 'a implement': () => ({ sharedEdits: [edit] }), 'a shared check m1': boom })
  assert.equal(W(r, 'a').merged, true)
  assert(order.includes('b implement'), 'the dependent ran')
  assert.notEqual(r.repos[0].verdict, 'pass', JSON.stringify(r.repos[0].verdict))
  assert(JSON.stringify(r.repos[0]).includes('S-a-m1-X'), JSON.stringify(r.repos[0].findings)) })
await t('D34b a crash before any merge: merged false, the findings gathered so far are kept and carried', async () => {
  const { r } = await go({ cycles: 1, workstreams: [ws('a')] }, {
    'a implement': () => ({ questions: [Q('c1-F1: keep the clause?')] }),
    'a review c1': () => ({ findings: [F('c1-F1')] }),
    'a validate c1': boom,
  })
  const a = W(r, 'a')
  assert.equal(a.merged, false)
  assert.equal(a.status, 'crashed')
  assert(a.findings.some(f => f.id === 'c1-F1'), JSON.stringify(a.findings))
  assert.equal(a.questions.length, 1)
  assert(/^crashed: /.test(a.escalations.at(-1)), JSON.stringify(a.escalations))
  assert(r.carryForward.workstreams.a.findings.some(f => f.id === 'c1-F1'), JSON.stringify(r.carryForward.workstreams.a)) })
await t('D34c (control) a workstream that never started keeps every notRun key', async () => {
  const { r } = await go({ cycles: 1, workstreams: [ws('a'), ws('b', { after: ['a'] })] }, { 'a implement': () => ({ status: 'blocked', ok: false, questions: [Q('which?')] }) })
  const b = W(r, 'b')
  for (const k of NOTRUN_KEYS) assert(k in b, `key ${k}`)
  assert.equal(b.merged, false)
  assert(/NOT started/.test(b.escalations[0]), JSON.stringify(b.escalations))
  assert(!b.status) })

// ---- D45. a repo question about <ws>:<id> is dropped when the workstream already asks about <id> ----
const count = (r, s) => r.questions.filter(q => q.q.includes(s)).length
const wsAsks = { 'a implement': () => ({ questions: [Q('c1-F1: keep the clause?')] }) }
await t('D45a a whole-branch question a:c1-F1 asks once when workstream a asks about c1-F1', async () => {
  const { r } = await go({ cycles: 1, workstreams: [ws('a')] }, { ...wsAsks, 'one validate': () => ({ questions: [Q('a:c1-F1: keep the clause?')] }) })
  assert.equal(count(r, 'c1-F1'), 1, JSON.stringify(r.questions)) })
await t('D45a2 the same through a recheck', async () => {
  const { r } = await go({ cycles: 1, workstreams: [ws('a')] }, { ...wsAsks,
    'one validate': () => ({ verdict: 'fail', findings: [F('V-F1')] }), 'one recheck r1': () => ({ verified: ['V-F1'], questions: [Q('a:c1-F1: keep the clause?')] }) })
  assert.equal(count(r, 'c1-F1'), 1, JSON.stringify(r.questions)) })
await t('D45b (control) kept: a:c1-F1 when a never asked about it, a no-id question, and b\'s c1-F1 does not suppress a:c1-F1', async () => {
  const two = { cycles: 1, workstreams: [ws('a'), ws('b')] }
  const repoQs = [Q('a:c1-F1: keep the clause?'), Q('Which premise holds?')]
  const none = await go({ cycles: 1, workstreams: [ws('a')] }, { 'one validate': () => ({ questions: repoQs }) })
  assert.deepEqual(none.r.repos[0].questions.map(q => q.q), repoQs.map(q => q.q))
  const { r } = await go(two, { 'b implement': () => ({ questions: [Q('c1-F1: b asks')] }), 'one validate': () => ({ questions: repoQs }) })
  assert.deepEqual(r.repos[0].questions.map(q => q.q), repoQs.map(q => q.q), JSON.stringify(r.repos[0].questions)) })
await t('D45c (control) a question dropped from the workstream list no longer suppresses a repo question', async () => {
  const soft = Q('c1-F1: optional: also flip the stale assertion?')
  const { r } = await go({ cycles: 1, workstreams: [ws('a')] }, {
    'a implement': () => ({ status: 'blocked', ok: true, questions: [soft] }),
    'a review c1': () => ({ findings: [F('c1-F1')] }), 'a validate c1': () => ({ verified: ['c1-F1'] }),
    'a fix c1': () => ({ answers: [{ id: 'c1-F1', action: 'fixed', note: 'flipped' }], settles: ['Q1'] }),
    'one validate': () => ({ questions: [Q('a:c1-F1: the flip is still open?')] }),
  })
  assert.equal(W(r, 'a').questions.length, 0, JSON.stringify(W(r, 'a').questions))
  assert.deepEqual(r.repos[0].questions.map(q => q.q), ['a:c1-F1: the flip is still open?'], JSON.stringify(r.repos[0].questions)) })
await t('D45d (guard) a soft workstream question the whole-branch fix settles later no longer hides the repo question it suppressed', async () => {
  const soft = Q('c1-F1: optional: also flip the stale assertion?')
  const { r } = await go({ cycles: 1, workstreams: [ws('a')] }, {
    'a implement': () => ({ status: 'blocked', ok: true, questions: [soft] }),
    'one validate': () => ({ verdict: 'fail', findings: [F('V-F1')], questions: [Q('a:c1-F1: which wins?')] }),
    'one fix r1': () => ({ answers: [{ id: 'V-F1', action: 'fixed', note: 'f' }], settles: ['a:Q1'] }),
    'one recheck r1': () => ({ verified: ['V-F1'] }),
  })
  assert(r.questions.some(q => q.q.includes('a:c1-F1: which wins?')), JSON.stringify(r.questions)) })
await t('D45e (guard) a handed finding the fixer escalates while settling a soft question keeps its escalation question', async () => {
  const soft = Q('c1-F1: optional: also flip the stale assertion?')
  const { r } = await go({ cycles: 1, workstreams: [ws('a', { files: ['a/'] })] }, {
    'a implement': () => ({ status: 'blocked', ok: true, questions: [soft] }),
    'a review c1': () => ({ findings: [F('c1-F1', 'critical', 'b/old.test.js:3')] }),
    'a fix c1': () => ({ answers: [{ id: 'c1-F1', action: 'carried', note: 'outside a/' }] }),
    'a validate c1': () => ({ verified: ['c1-F1'] }),
    'one validate': () => ({ verdict: 'fail', findings: [F('V-F1')] }),
    'one fix r1': () => ({ answers: [{ id: 'V-F1', action: 'fixed', note: 'f' }, { id: 'a:c1-F1', action: 'escalated', note: 'brief conflict' }], settles: ['a:Q1'] }),
    'one recheck r1': () => ({ verified: ['V-F1', 'a:c1-F1'] }),
  })
  assert(r.questions.some(q => q.q.includes('a:c1-F1')), JSON.stringify([r.questions, r.repos[0].findings.map(f=>[f.id,f.status]), r.repos[0].verdict, r.workstreams[0].questions])) })
await t('D45f (guard) a workstream named p keeps another workstream\'s own p:c1-F1 question (p: is the resume prefix there)', async () => {
  const { r } = await go({ cycles: 1, workstreams: [ws('p'), ws('x')] }, { 'p implement': () => ({ questions: [Q('c1-F1: p asks')] }), 'x implement': () => ({ questions: [Q('p:c1-F1: x asks about a handed one')] }) })
  assert.deepEqual(W(r, 'x').questions.map(q => q.q), ['p:c1-F1: x asks about a handed one'], JSON.stringify(W(r, 'x').questions)) })
await t('D34h a crashed merged workstream: a later drop of its question is seen by addQs (one object), so a docs question a:c1-F1 is kept', async () => {
  const { r } = await go({ cycles: 1, workstreams: [ws('a', { files: ['a/'] })] }, {
    'a implement': () => ({ sharedEdits: 'x' }),
    'a review c1': () => ({ findings: [F('c1-F1', 'critical', 'b/old.test.js:3')] }),
    'a fix c1': () => ({ answers: [{ id: 'c1-F1', action: 'carried', note: 'outside a/' }], sharedEdits: 'x' }),
    'a validate c1': () => ({ verified: ['c1-F1'], questions: [Q('c1-F1: may the base test change?')] }),
    'one validate': () => ({ verdict: 'fail', findings: [F('V-F1')] }),
    'one fix r1': () => ({ answers: [{ id: 'V-F1', action: 'fixed', note: 'f' }, { id: 'a:c1-F1', action: 'fixed', note: 'f' }] }),
    'one recheck r1': () => ({ verified: ['V-F1', 'a:c1-F1'] }),
    'one docs': () => ({ sha: SHA(80), files: ['README.md'] }),
    'one docs validate': () => ({ sha: SHA(80), questions: [Q('a:c1-F1: the README still says the old test stays; keep?')] }),
  })
  assert.equal(W(r, 'a').status, 'crashed')
  assert(!W(r, 'a').questions.length, 'the whole-branch pass dropped the question about the fixed handed finding: ' + JSON.stringify(W(r, 'a').questions))
  assert(r.questions.some(q => q.q.includes('README still says')), JSON.stringify(r.questions)) })
await t('D34i a workstream that crashed after merging, before its human check, pauses the repo', async () => {
  const { r } = await go({ cycles: 1, workstreams: [ws('a', { humanCheck: 'look at it' })] }, { 'a implement': () => ({ sharedEdits: 'x' }) })
  assert.equal(W(r, 'a').merged, true)
  assert.equal(r.repos[0].verdict, 'paused', JSON.stringify(r.repos[0].verdict)) })

if (fails.length) { console.error(fails.join('\n')); process.exit(1) }
console.log('crashed-workstream state and cross-list ask-once checks ok')
