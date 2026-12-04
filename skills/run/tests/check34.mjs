// 0.4.16: a contract check that did not pass is never a silent pass, and a wholeBranch re-run keeps the contract check and the docs limits.
// Every scenario fails against the 0.4.14 script and skill text except the ones marked (control).
import { Run } from './run.mjs'
import assert from 'node:assert'
import { readFileSync } from 'node:fs'
const SHA = n => (n + '').padStart(40, 'a')
const parallel = fs => Promise.all(fs.map(f => f().catch(() => null)))
const free = { total: null, spent: () => 0, remaining: () => Infinity }
const green = { green: true, summary: '12 passed', command: 'npm test', flaky: [] }
const push = { status: 'done', ok: true, tests: 't', gateTail: 'OK\ngate exit=0', sharedEdits: [], decisions: [], questions: [], notes: [] }
const F = (id, severity = 'major', where = 'a/x.py:3') => ({ id, severity, kind: 'bug', where, issue: `issue ${id}`, evidence: 'test t1 red' })
const ROW = { file: 'README.md', intent: 'add the row | `a(x)` | Returns x. | after the b row; nothing else changes' }
const ws = (id, repo = '/r/one', extra = {}) => ({ id, repo, featureBranch: 'f', branch: `f--${id}`, model: 'sonnet', brief: `brief ${id}`, gate: 'npm test', files: [`${id}/`], ...extra })
const TWO = { cycles: 1, workstreams: [ws('a'), ws('b', '/r/two')] }
// sc[label](prompt, k) overrides a step's k-th attempt; null = the agent died
const go = async (args, sc = {}) => {
  const prompts = {}, all = {}, order = [], head = {}, tip = {}
  let n = 0
  const agent = async (p, o) => {
    const L = o.label.replace(/ attempt \d$/, ''), id = L.split(' ')[0]
    const repo = args.workstreams.find(w => w.id === id)?.repo || `/r/${id}`
    prompts[L] = p; (all[L] ||= []).push(p); order.push(o.label)
    const own = sc[L]?.(p, all[L].length)
    if (own === null) return null
    tip[repo] ||= SHA(500 + repo.length)
    if (L.startsWith('health ')) return { ok: true, notes: 'git version 2', ...own }
    if (L.endsWith(' implement') || / fix c\d$/.test(L)) { const r = { ...push, sha: SHA(200 + ++n), answers: [], ...own }; head[id] = r.sha; return r }
    if (/ review c\d$/.test(L)) return { headSha: head[id], findings: [], ...own }
    if (/ validate c\d$/.test(L)) return { headSha: head[id], gate: green, evidence: 'e', verified: [], open: [], questions: [], ...own }
    if (L.endsWith(' merge')) return { ...push, sha: tip[repo], preMergeSha: SHA(40), baseAtMerge: SHA(41), ...own }
    if (/ fix r\d$/.test(L)) { const r = { ...push, sha: SHA(700 + ++n), answers: [], ...own }; tip[repo] = r.sha; return r }
    if (L.endsWith(' docs')) return { baseSha: tip[repo], sha: '', files: [], prBody: false, ok: true, tests: 't', notes: [], ...own }
    if (L.endsWith(' review')) return { headSha: tip[repo], findings: [], seams: 'none', ...own }
    if (/ (validate|recheck r\d)$/.test(L)) return { verdict: 'pass', sections: 's', sha: tip[repo], tests: 't', gate: green, findings: [], verified: [], questions: [], ...own }
    if (L === 'contracts') return { verdict: 'pass', sections: 's', findings: [], ...own }
    throw new Error('unmocked ' + L)
  }
  let timer
  const hung = new Promise((_, no) => { timer = setTimeout(() => no(new Error('the run hung')), 2000) })
  const r = await Promise.race([Run(args, agent, parallel, () => {}, free), hung]).finally(() => clearTimeout(timer))
  return { r, prompts, all, order }
}
const fails = []
const t = async (name, fn) => { try { await fn() } catch (e) { fails.push(`${name}: ${e.message.split('\n').slice(0, 8).join(' ')}`) } }
const contractQ = r => r.questions.filter(q => /contract check/.test(q.q))

// ---- 1. a contract check that did not pass raises a question ----
await t('1a a contract validator that died 3 times: verdict fail, no findings, and one question to re-run it', async () => {
  const { r, order } = await go(TWO, { contracts: () => null })
  assert.equal(order.filter(L => L.startsWith('contracts')).length, 3, order.join())
  assert.deepEqual([r.crossRepo.verdict, r.crossRepo.findings], ['fail', []])
  const qs = contractQ(r)
  assert.equal(qs.length, 1, JSON.stringify(r.questions))
  assert(/did not run to a verdict/.test(qs[0].q) && /died 3 times/.test(qs[0].q) && /No contract between the repos is verified/.test(qs[0].q), qs[0].q)
  assert(qs[0].options.includes(qs[0].default) && /wholeBranch/.test(qs[0].default) && qs[0].options.some(o => /without the contract check/.test(o)), JSON.stringify(qs[0])) })
await t('1e a contract check that crashed returns verdict fail, not null, and asks the same question', async () => {
  const { r } = await go(TWO, { contracts: () => { throw new Error('boom') }, 'health contracts': () => { throw new Error('boom') } })
  assert.equal(r.crossRepo?.verdict, 'fail', JSON.stringify(r.crossRepo))
  assert.equal(contractQ(r).length, 1, JSON.stringify(r.questions)) })
await t('1b a fail verdict with only minor findings asks too, saying the check returned that verdict', async () => {
  const { r } = await go(TWO, { contracts: () => ({ verdict: 'fail', sections: '1 fail: enum drift', findings: [F('X-F1', 'minor')] }) })
  const qs = contractQ(r)
  assert.equal(qs.length, 1, JSON.stringify(r.questions))
  assert(/returned verdict fail with no blocker: 1 fail: enum drift/.test(qs[0].q) && !/did not run/.test(qs[0].q), qs[0].q) })
await t('1c (control) an open contract blocker keeps its own question and gets no second one', async () => {
  const { r } = await go(TWO, { contracts: () => ({ verdict: 'fail', sections: 's', findings: [F('X-F1')] }) })
  const qs = contractQ(r)
  assert.equal(qs.length, 1, JSON.stringify(r.questions))
  assert(/left these open/.test(qs[0].q), qs[0].q) })
await t('1d (control) a passed contract check and a one-repo run raise no contract question', async () => {
  const pass = await go(TWO)
  assert.deepEqual([pass.r.crossRepo.verdict, contractQ(pass.r)], ['pass', []])
  const one = await go({ cycles: 1, workstreams: [ws('a')] })
  assert.deepEqual([one.r.crossRepo, contractQ(one.r)], [null, []]) })

// ---- 2. a wholeBranch re-run keeps the docs limits ----
const CF = { call: 1, workstreams: { a: { handed: [], open: [], findings: [], sharedEdits: [ROW] } }, repos: { '/r/one': { shared: [F('S-a-m1-F1')], passed: null } } }
await t('2a a wholeBranch re-run takes carryForward without resume, and its docs step gets the shared edits as limits', async () => {
  const { r, prompts } = await go({ ...TWO, stage: 'wholeBranch', carryForward: CF })
  assert(prompts['one docs'].includes(JSON.stringify([ROW])) && /They are limits on the docs/.test(prompts['one docs']), prompts['one docs'].slice(0, 600))
  assert(!/They are limits on the docs/.test(prompts['two docs']), 'only the repo whose merges applied them')
  assert.equal(r.crossRepo.verdict, 'pass') })
await t('2b a wholeBranch re-run ignores carryForward.repos: its shared-edits finding reaches neither the repo ledger nor the validator', async () => {
  const { r, prompts } = await go({ ...TWO, stage: 'wholeBranch', carryForward: CF })
  const one = r.repos.find(x => x.repo === '/r/one')
  assert(!JSON.stringify(one.findings).includes('S-a-m1-F1') && !prompts['one validate'].includes('S-a-m1-F1'), JSON.stringify(one.findings)) })
await t('2c (control) a full-stage call still needs resume for carryForward', async () => {
  await assert.rejects(go({ ...TWO, carryForward: CF }), /only for a resume/) })

// ---- 3. the whole-branch fixer calls the named replacement ----
await t('3a the whole-branch fixer deletes what an over-engineering finding names and calls its replacement', async () => {
  const { prompts } = await go({ cycles: 1, workstreams: [ws('a')] }, { 'one validate': () => ({ verdict: 'fail', findings: [{ ...F('V-F1'), kind: 'overengineering' }] }), 'one recheck r1': () => ({ verified: ['V-F1'] }) })
  assert(/delete what over-engineering findings say to delete and call what they name instead/.test(prompts['one fix r1']), prompts['one fix r1'].slice(0, 400)) })

// ---- 4. the skill text ----
const skill = readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8')
await t('4a the default path needs crossRepo.verdict pass or null', () => {
  const dp = skill.split('**Default path**')[1].split('Anything else')[0]
  assert(dp.includes('`crossRepo.verdict` `pass` or `null`'), dp) })
await t('4b a fix-up re-run keeps every repo of a multi-repo run and passes the full-stage carryForward', () => {
  const s = skill.split('**Every fix-up is then')[1].split('- Never resume after a hand fix')[0].replace(/\s+/g, ' ')
  assert(!/narrowed to the affected repos/.test(s), s)
  assert(/keep every repo of a run of two or more repos, so the contract check runs/.test(s) && /`carryForward` = the last full-stage result's `carryForward`/.test(s), s) })

if (fails.length) { console.error(fails.join('\n')); process.exit(1) }
console.log('contract verdict question and wholeBranch carryForward checks ok')
