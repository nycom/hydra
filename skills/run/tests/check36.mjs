// 0.4.20: the docs validator sees the questions already open and can return questions whenever one is open, with or without shared edits or doc minors.
// Every scenario fails against the 0.4.19 script except the ones marked (control).
import { Run } from './run.mjs'
import assert from 'node:assert'
const SHA = n => (n + '').padStart(40, 'a')
const parallel = fs => Promise.all(fs.map(f => f().catch(() => null)))
const free = { total: null, spent: () => 0, remaining: () => Infinity }
const green = { green: true, summary: '12 passed', command: 'npm test', flaky: [] }
const push = { status: 'done', ok: true, tests: 't', gateTail: 'OK\ngate exit=0', sharedEdits: [], decisions: [], questions: [], notes: [] }
const F = (id, where = 'a/x.py:3', severity = 'major', kind = 'bug') => ({ id, severity, kind, where, issue: `issue ${id}`, evidence: 'test t1 red' })
const ROW = { file: 'README.md', intent: 'add the row | `a(x)` | Returns x. | after the b row; nothing else changes' }
const Q = q => ({ q, options: ['keep the row', 'extend the row'], default: 'keep the row' })
const ws = (id, extra = {}) => ({ id, repo: '/r/one', featureBranch: 'f', branch: `f--${id}`, model: 'sonnet', brief: `brief ${id}`, gate: 'npm test', files: [`${id}/`], ...extra })
const BASE = SHA(500), DOC = SHA(900), FIX = SHA(901)
// sc[label](prompt, k) overrides a step's k-th attempt; null = the agent died
const go = async (args, sc = {}, per = 0) => {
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
  const r = await Promise.race([Run(args, agent, parallel, () => {}, { ...free, spent: () => spent }), hung]).finally(() => clearTimeout(timer))
  return { r, one: r.repos[0], a: r.workstreams[0], prompts, all, opts, order, ran: L => order.filter(l => l.replace(/ attempt \d$/, '') === L) }
}
const fails = []
const t = async (name, fn) => { try { await fn() } catch (e) { fails.push(`${name}: ${e.message.split('\n').slice(0, 8).join(' ')}`) } }
const ONE = { cycles: 1, workstreams: [ws('a')] }

const LIST = qs => `Already asked of the user, never re-ask: ${JSON.stringify(qs)}`
const SETTLE = /only the user can settle .* goes to questions, never to findings, and does not fail the verdict: both options/
const REFUTED = 'A line of this range that the code refutes is always a finding, never a question, whatever minor, limit or asked question names it.'
const RULE = 'a line they put in a file may be corrected where it is false, never otherwise extended or reworded'
const BASIC = ['verdict', 'sections', 'sha', 'tests', 'gate', 'findings']
const status = (one, id) => one.findings.find(e => e.id === id)?.status
const repoQ = { 'one validate': () => ({ questions: [Q('Which licence?')] }) }
const wsQ = { 'a implement': () => ({ questions: [Q('Round up?')] }) }
const docMajor = F('D-F1', 'README.md:12', 'major', 'docs')
const ask = Q('Extend the a row?')
// the docs validator fails the first validation and asks a question; the revalidate passes
const roundTrip = { ...repoQ, 'one docs validate': () => ({ verdict: 'fail', findings: [docMajor], questions: [ask], verified: [] }), 'one docs revalidate': () => ({ questions: [], verified: [] }) }
const clean = { 'one docs validate': () => ({ verdict: 'fail', findings: [docMajor] }) }

await t('1 a repo question alone gives the docs validator the list, the questions rule and the questions schema', async () => {
  const { prompts, opts } = await go(ONE, repoQ)
  const p = prompts['one docs validate']
  assert(p.includes(LIST(['Which licence?'])), 'list')
  assert(SETTLE.test(p), 'questions rule')
  assert(p.includes(REFUTED), 'refuted rule')
  assert(!p.includes(RULE) && !p.includes('Open minors in doc files'), 'no limits, no minors')
  for (const k of ['questions', 'verified']) assert(opts['one docs validate'].schema.required.includes(k), k) })
await t('2 a workstream question alone does the same', async () => {
  const { prompts, opts } = await go(ONE, wsQ)
  assert(prompts['one docs validate'].includes(LIST(['Round up?'])), 'list')
  assert(SETTLE.test(prompts['one docs validate']), 'questions rule')
  assert(opts['one docs validate'].schema.required.includes('questions'), 'schema') })
await t('3 a docs finding only the user can settle becomes a question: no fix round, the repo passes', async () => {
  const { r, one, ran } = await go(ONE, { ...repoQ, 'one docs validate': p => SETTLE.test(p) ? { questions: [ask], verified: [] } : { verdict: 'fail', findings: [docMajor] } })
  assert.deepEqual([one.verdict, ran('one docs fix').length, one.questions.map(q => q.q)], ['pass', 0, ['Which licence?', ask.q]])
  assert(r.questions.map(q => q.q).includes(`one: ${ask.q}`)) })
await t('4 a doc minor that is already a question: the validator is told, and its verified id settles nothing', async () => {
  const { prompts, one } = await go(ONE, { 'one validate': () => ({ findings: [F('V-Q', 'README.md:7', 'minor', 'docs')], questions: [Q('V-Q: which wording?')] }),
    'one docs validate': () => ({ verified: ['V-Q'], questions: [] }) })
  assert(prompts['one docs validate'].includes(LIST(['V-Q: which wording?'])), 'list')
  assert(!prompts['one docs validate'].includes('Open minors in doc files'), 'no minors')
  assert(!prompts['one docs'].includes('"V-Q"'), 'docs agent not given the asked minor')
  assert.deepEqual([one.verdict, status(one, 'V-Q')], ['pass', 'open']) })
await t('5 the revalidate after a fix round lists the first validation\'s question too, under the same schema', async () => {
  const { r, one, prompts, opts } = await go(ONE, roundTrip)
  assert(prompts['one docs revalidate'].includes(LIST(['Which licence?', ask.q])), 'list')
  assert(SETTLE.test(prompts['one docs revalidate']), 'questions rule')
  assert.deepEqual({ ...opts['one docs revalidate'], label: '' }, { ...opts['one docs validate'], label: '' })
  assert(opts['one docs revalidate'].schema.required.includes('questions'), 'schema')
  assert.equal(one.verdict, 'pass')
  assert.deepEqual(r.questions.map(q => q.q), ['one: Which licence?', `one: ${ask.q}`]) })
await t('6 a question text held twice is listed once', async () => {
  const { prompts } = await go({ cycles: 1, workstreams: [ws('a'), ws('b')] },
    { 'a implement': () => ({ questions: [Q('Round up?')], sharedEdits: [ROW] }), 'b implement': () => ({ questions: [Q('Round up?')] }) })
  assert(prompts['one docs validate'].includes(LIST(['Round up?'])), prompts['one docs validate'].match(/Already asked[^\n]*/)?.[0]) })
await t('7 (control) no question, no shared edit, no doc minor: the basic schema and none of the text, on both validations', async () => {
  const { prompts, opts } = await go(ONE, clean)
  for (const L of ['one docs validate', 'one docs revalidate']) {
    assert.deepEqual(opts[L].schema.required, BASIC, L)
    for (const x of ['Already asked', 'goes to questions', REFUTED]) assert(!prompts[L].includes(x), `${L}: ${x}`) } })
await t('8 (control) the docs agent and the docs fixer are not shown the questions', async () => {
  const { prompts } = await go(ONE, roundTrip)
  for (const L of ['one docs', 'one docs fix'])
    for (const x of ['Already asked', 'goes to questions']) assert(!prompts[L].includes(x), `${L}: ${x}`) })
await t('9 (control) labels, phase, agent type and model are as before', async () => {
  const { opts, prompts } = await go(ONE, roundTrip), base = await go(ONE, clean)
  const v = opts['one docs validate']
  assert.deepEqual([v.label, v.phase, v.model, v.effort], ['one docs validate', 'Docs sync', 'opus', 'high'])
  // step() keeps gated to itself; a gated docs validation is one whose prompt runs the gate
  for (const L of ['one docs validate', 'one docs revalidate']) assert(prompts[L].includes('Run the gate and report gate'), `${L}: gated`)
  assert.equal(opts['one docs revalidate'].label, 'one docs revalidate')
  assert.equal(opts['one docs revalidate'].agentType, v.agentType)
  assert.equal(base.opts['one docs validate'].agentType, v.agentType) })

if (fails.length) { console.error(fails.join('\n')); process.exit(1) }
console.log('docs validator asked-list checks ok')
