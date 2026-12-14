// 0.4.19: every step that pushes returns its result alone, after the push, with the ls-remote sha; and each question reaches the user once.
// Every scenario fails against the 0.4.18 script except the ones marked (control).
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
  const prompts = {}, all = {}, head = {}, tip = {}
  let n = 0
  const agent = async (p, o) => {
    const L = o.label.replace(/ attempt \d$/, ''), id = L.split(' ')[0]
    const repo = args.workstreams.find(w => w.id === id)?.repo || `/r/${id}`
    prompts[L] = p; (all[L] ||= []).push(p)
    const own = sc[L]?.(p, all[L].length)
    if (own === null) return null
    tip[repo] ||= SHA(500 + repo.length)
    if (L.endsWith(' implement') || / fix c\d$/.test(L)) { const r = { ...push, sha: SHA(200 + ++n), answers: [], ...own }; head[id] = r.sha; return r }
    if (/ review c\d$/.test(L)) return { headSha: head[id], findings: [], ...own }
    if (/ validate c\d$/.test(L)) return { headSha: head[id], gate: green, evidence: 'e', verified: [], open: [], questions: [], ...own }
    if (L.endsWith(' merge')) return { ...push, sha: tip[repo], preMergeSha: SHA(40), baseAtMerge: SHA(41), ...own }
    if (/ fix r\d$/.test(L)) { const r = { ...push, sha: SHA(700 + ++n), answers: [], ...own }; tip[repo] = r.sha; return r }
    if (L.endsWith(' promote')) return { ok: true, sha: (p.match(/ to ([0-9a-f]{40})\./) || [])[1], notes: [], ...own }
    if (L.endsWith(' docs')) return { baseSha: tip[repo], sha: '', files: [], prBody: false, ok: true, tests: 't', notes: [], ...own }
    if (L.endsWith(' review')) return { headSha: tip[repo], findings: [], seams: 'none', ...own }
    if (/ (validate|recheck r\d)$/.test(L)) return { verdict: 'pass', sections: 's', sha: tip[repo], tests: 't', gate: green, findings: [], verified: [], questions: [], ...own }
    if (L === 'contracts') return { verdict: 'pass', sections: 's', findings: [], ...own }
    throw new Error('unmocked ' + L)
  }
  const r = await Run(args, agent, parallel, () => {}, free)
  return { r, prompts, all }
}
const fails = []
const t = async (name, fn) => { try { await fn() } catch (e) { fails.push(`${name}: ${e.message.split('\n').slice(0, 8).join(' ')}`) } }
const one = { cycles: 1, workstreams: [ws('a')] }
const count = (p, s) => p.split(s).length - 1

// ---- A. no placeholder sha from a final result sent beside the push ----
const LAST = 'Return the final result only in a message of its own, after every command\'s output is back, with the sha git ls-remote printed; never an invented or all-zero sha.'
await t('A1 every step that pushes is told once to return its result alone, with the ls-remote sha', async () => {
  const { prompts } = await go(one, {
    'a review c1': () => ({ findings: [F('c1-F1')] }), 'a validate c1': () => ({ verified: ['c1-F1'] }),
    'one validate': () => ({ verdict: 'fail', findings: [F('V-F1')] }), 'one recheck r1': () => ({ verified: ['V-F1'] }),
  })
  for (const L of ['a implement', 'a fix c1', 'a merge', 'one fix r1', 'one promote']) assert.equal(count(prompts[L] || '', LAST), 1, `${L}: ${prompts[L]?.slice(-600)}`) })
await t('A2 (control) a read-only reviewer or validator is not told', async () => {
  const { prompts } = await go(one, { 'a review c1': () => ({ findings: [F('c1-F1')] }), 'a validate c1': () => ({ verified: ['c1-F1'] }) })
  for (const L of ['a review c1', 'a validate c1', 'one validate']) assert(!prompts[L].includes(LAST), L) })

// ---- B1. agents that can return questions see the open ones, and ask about a finding by its id ----
const ID_RULE = 'A question about a finding starts with that finding\'s id (e.g. "c1-F2: ...").'
const asked = p => { const m = p.match(/Already asked of the user, never re-ask: (\[[^\n]*?\])(?= Handed|\.? |\n|$)/); return m && JSON.parse(m[1]) }
await t('B1a the delta validator, the next fixer and the whole-branch fixer see the questions already open', async () => {
  const { prompts } = await go({ cycles: 2, workstreams: [ws('a')] }, {
    'a review c1': () => ({ findings: [F('c1-F1')] }),
    'a fix c1': () => ({ answers: [{ id: 'c1-F1', action: 'answered', note: 'defensible' }], questions: [Q('c1-F1: keep or change?')] }),
    'a validate c1': () => ({ verified: ['c1-F1'], open: [F('v1-F1')], questions: [Q('which premise holds?')] }),
    'a validate c2': () => ({ verified: ['v1-F1'] }),
    'one validate': () => ({ verdict: 'fail', findings: [F('V-F1')] }), 'one recheck r1': () => ({ verified: ['V-F1'] }),
  })
  assert.deepEqual(asked(prompts['a validate c1']), ['c1-F1: keep or change?'], prompts['a validate c1'])
  assert.deepEqual(asked(prompts['a fix c2']), ['c1-F1: keep or change?', 'which premise holds?'], prompts['a fix c2'])
  assert.deepEqual(asked(prompts['one fix r1']), ['c1-F1: keep or change?', 'which premise holds?'], prompts['one fix r1']) })
await t('B1b every workstream and whole-branch validator asks about a finding by its id; none is shown an empty list', async () => {
  const { prompts } = await go(one, { 'a review c1': () => ({ findings: [F('c1-F1')] }), 'a validate c1': () => ({ verified: ['c1-F1'] }), 'one validate': () => ({ verdict: 'fail', findings: [F('V-F1')] }), 'one recheck r1': () => ({ verified: ['V-F1'] }) })
  const { prompts: p2 } = await go(one)
  for (const [L, p] of [['clean-review validate c1', p2['a validate c1']], ['delta validate c1', prompts['a validate c1']], ['one validate', prompts['one validate']], ['one recheck r1', prompts['one recheck r1']]]) {
    assert.equal(count(p, ID_RULE), 1, L)
    assert(!p.includes('never re-ask: []') && !p.includes('Already asked'), `${L}: nothing asked yet`)
  }
  assert(!prompts['a fix c1'].includes('Already asked'), 'fixer: nothing asked yet') })

// ---- B2. the script keeps the first question about a finding ----
await t('B2a a validator re-asking an escalated finding by its id adds nothing; one with no id and one about another id are kept', async () => {
  const { r } = await go(one, {
    'a review c1': () => ({ findings: [F('c1-F1')] }),
    'a fix c1': () => ({ answers: [{ id: 'c1-F1', action: 'escalated', note: 'brief conflict' }], questions: [Q('c1-F1: the brief clause conflicts, keep it?'), Q('c1-F1: a second wording')] }),
    'a validate c1': () => ({ verified: ['c1-F1'], questions: [Q('c1-F1: the same conflict, asked again'), Q('Which premise holds?'), Q('v1-F2: another finding'), Q('p:c1-F1: a prefixed id is its own token'), Q('v1-G: the gate is red, flaky?'), Q('v1-G: a gate id has no digit, asked again'), Q('non-ASCII names: reject?'), Q('non-ASCII names: or transliterate?')] }),
  })
  const w = r.workstreams[0]
  assert.deepEqual(w.questions.map(q => q.q), ['c1-F1: the brief clause conflicts, keep it?', 'Which premise holds?', 'v1-F2: another finding', 'p:c1-F1: a prefixed id is its own token', 'v1-G: the gate is red, flaky?', 'non-ASCII names: reject?', 'non-ASCII names: or transliterate?'], JSON.stringify(w.questions))
  assert.deepEqual(w.decision?.questions.map(q => q.q), ['c1-F1: the brief clause conflicts, keep it?'], 'the held escalation still blocks on its one question') })
const two = (c1, c2) => go({ cycles: 2, workstreams: [ws('a')] }, {
  'a review c1': () => ({ findings: [F('c1-F1')] }), ...c1,
  'a fix c2': () => ({ answers: [{ id: 'c1-F1', action: 'escalated', note: 'still a brief conflict' }] }),
  'a validate c2': () => ({ verified: ['c1-F1'] }), ...c2,
})
const onlyOne = r => { const w = r.workstreams[0], qs = w.questions.map(q => q.q); assert(qs.length === 1 && qs[0].startsWith('c1-F1'), JSON.stringify(qs)); assert.equal(w.decision?.questions.filter(q => q.q.startsWith('c1-F1')).length ?? 0, w.decision ? 1 : 0, JSON.stringify(w.decision?.questions)) }
await t('B2d a later fixer escalating, without a question, a finding a validator already asked about adds nothing', async () => {
  const { r } = await two({
    'a fix c1': () => ({ answers: [{ id: 'c1-F1', action: 'answered', note: 'defensible' }] }),
    'a validate c1': () => ({ open: [F('c1-F1')], questions: [Q('c1-F1: the brief and repo disagree, keep?')] }),
  })
  onlyOne(r) })
await t('B2e re-escalated in cycle 2 without a fixer question (it was told never to re-ask) adds nothing', async () => {
  const { r } = await two({
    'a fix c1': () => ({ answers: [{ id: 'c1-F1', action: 'escalated', note: 'brief conflict' }], questions: [Q('c1-F1: keep the clause?')] }),
    'a validate c1': () => ({ open: [F('c1-F1')] }),
  })
  onlyOne(r) })
await t('B2b whole-branch: the recheck re-asking the fixer\'s escalation adds nothing; repo questions keep the first', async () => {
  const { r } = await go(one, {
    'one validate': () => ({ verdict: 'fail', findings: [F('V-F1'), F('V-F2')], questions: [Q('V-F2: conflict?')] }),
    'one fix r1': () => ({ answers: [{ id: 'V-F1', action: 'escalated', note: 'conflict' }, { id: 'V-F2', action: 'escalated', note: 'conflict' }], questions: [Q('V-F1: keep it?'), Q('V-F2: asked again by the fixer')] }),
    'one recheck r1': () => ({ verified: ['V-F1', 'V-F2'], questions: [Q('V-F1: the recheck asks it again'), Q('No id at all')] }),
  })
  assert.deepEqual(r.repos[0].questions.map(q => q.q), ['V-F2: conflict?', 'V-F1: keep it?', 'No id at all'], JSON.stringify(r.repos[0].questions)) })
await t('B2c (control) without a fixer question, the escalation question is still made once from the finding', async () => {
  const { r } = await go(one, {
    'a review c1': () => ({ findings: [F('c1-F1')] }),
    'a fix c1': () => ({ answers: [{ id: 'c1-F1', action: 'escalated', note: 'brief conflict' }] }),
    'a validate c1': () => ({ verified: ['c1-F1'] }),
  })
  const qs = r.workstreams[0].questions.map(q => q.q)
  assert(qs.length === 1 && qs[0].startsWith('c1-F1 (a/x.py:3: issue c1-F1) was escalated by the fixer'), JSON.stringify(qs)) })

if (fails.length) { console.error(fails.join('\n')); process.exit(1) }
console.log('result-alone sha and ask-once checks ok')
