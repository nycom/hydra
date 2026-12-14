// Cost levers: cycles default 1, lite default for sonnet, scoped fix-up re-runs (fixupFrom), agent and coordinator text, cost.mjs per-agent profile.
import { Run } from './run.mjs'
import assert from 'node:assert'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cost } from '../cost.mjs'
import { core, refs } from './skill-text.mjs'
const SHA = n => (n + '').padStart(40, 'a')
const parallel = fs => Promise.all(fs.map(f => f().catch(() => null)))
const free = { total: null, spent: () => 0, remaining: () => Infinity }
const push = { status: 'done', ok: true, tests: 't', gateTail: 'gate exit=0', sharedEdits: [], decisions: [], questions: [], notes: [] }
const green = { green: true, summary: '12 passed', command: 'npm test', flaky: [] }
const F = (id, severity = 'major', where = 'x.py:3') => ({ id, severity, kind: 'bug', where, issue: `issue ${id}`, evidence: 'test t1 red' })
function mock(args, sc = {}) {
  const all = {}, order = [], head = {}
  let n = 0
  const repoOf = L => { const w = args.workstreams.find(w => L.startsWith(`${w.id} `)); return w ? w.repo : `/r/${L.split(' ')[0]}` }
  const agent = async (p, o) => {
    const L = o.label.replace(/ attempt \d$/, '')
    ;(all[L] ||= []).push(p); order.push(o.label)
    const id = L.split(' ')[0], repo = repoOf(L)
    const own = sc[L]?.(p, all[L].length)
    if (own === null) return null
    if (L.startsWith('health ')) return { ok: true, notes: 'git version 2', ...own }
    if (L.endsWith('implement')) return (head[id] = SHA(id.charCodeAt(0)), { ...push, sha: head[id], ...own })
    if (/fix c(\d)/.test(L)) { const r = { ...push, sha: SHA(200 + ++n), answers: [], ...own }; head[id] = r.sha; return r }
    if (/review c\d/.test(L)) return { headSha: head[id], findings: [], ...own }
    if (/validate c\d/.test(L)) return { headSha: head[id], gate: green, evidence: 'e', verified: [], open: [], questions: [], ...own }
    if (L.endsWith('merge')) { const pre = head[repo] || SHA(40); head[repo] = SHA(500 + ++n); return { ...push, sha: head[repo], preMergeSha: pre, baseAtMerge: SHA(40), ...own } }
    if (L.endsWith(' review')) return { headSha: head[repo] || SHA(4000), findings: [], seams: 'none', ...own }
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
  return { agent, all, order }
}
const ws = (id, extra = {}) => ({ id, repo: '/r/one', featureBranch: 'f', branch: `f--${id}`, model: 'sonnet', brief: `brief ${id}`, gate: 'npm test', files: [`${id}/`], ...extra })
const go = async (args, sc) => {
  const m = mock(args, sc)
  let timer
  const hung = new Promise((_, no) => { timer = setTimeout(() => no(new Error('the run hung')), 2000) })
  const r = await Promise.race([Run(args, m.agent, parallel, () => {}, free), hung]).finally(() => clearTimeout(timer))
  return { r, ...m }
}
const STOP = new Error('stop')
const stop = () => { throw STOP }
const argErr = async a => { try { await Run(structuredClone(a), stop, stop, stop, free) } catch (e) { return e === STOP ? '' : e.message } return '' }
const fails = []
const t = async (name, fn) => { try { await fn() } catch (e) { fails.push(`${name}: ${e.message.split('\n')[0]}`) } }
const has = (order, L) => order.some(x => x.replace(/ attempt \d$/, '') === L)
// a major in c1 that the fix resolves
const fixed = { 'a review c1': () => ({ findings: [F('c1-F1')] }), 'a validate c1': () => ({ verified: ['c1-F1'] }) }

// ---- cycles: default 1, so no re-review after a validated fix ----
await t('cycles default 1: a validated fix merges without a c2 review', async () => {
  const { r, order } = await go({ workstreams: [ws('a', { model: 'opus' })] }, fixed)
  assert(has(order, 'a fix c1') && has(order, 'a validate c1'), 'the fix is still rechecked: ' + order)
  assert(!has(order, 'a review c2'), 'no re-review after a validated fix: ' + order)
  assert.equal(r.cycles, 1)
  assert.equal(r.maxCycles, 4, 'the default cap stays 4')
  assert.equal(r.workstreams[0].merged, true) })
await t('cycles default 1: a blocker the recheck leaves open still gets another fix and recheck', async () => {
  const { r, order } = await go({ workstreams: [ws('a', { model: 'opus' })] }, { 'a review c1': () => ({ findings: [F('c1-F1')] }), 'a validate c1': (p, k) => k === 1 ? { open: [F('c1-F1')] } : {}, 'a validate c2': () => ({ verified: ['c1-F1'] }) })
  assert(has(order, 'a fix c2') && has(order, 'a validate c2'), order.join(', '))
  assert.equal(r.workstreams[0].extended, true) })
await t('explicit cycles 2 still re-reviews; cycles null still converges', async () => {
  for (const cycles of [2, null]) {
    const { order } = await go({ cycles, workstreams: [ws('a', { model: 'opus' })] }, fixed)
    assert(has(order, 'a review c2'), `cycles ${cycles}: ${order}`)
  } })

// ---- lite: default true on sonnet ----
await t('lite defaults to true on a sonnet workstream: no reviewer, the opus validator checks it', async () => {
  const { all, order } = await go({ workstreams: [ws('a')] }, {})
  assert(!order.some(L => / review c\d/.test(L)), order.join(', '))
  assert(all['a validate c1'][0].includes('Lite workstream'), 'the validator knows it is the only check') })
await t('lite: false keeps the reviews on sonnet; opus is unchanged', async () => {
  for (const w of [ws('a', { lite: false }), ws('a', { model: 'opus' })]) {
    const { order } = await go({ workstreams: [w] }, {})
    assert(has(order, 'a review c1'), JSON.stringify(w) + ' ' + order)
  } })

// ---- fixupFrom: a scoped whole-branch re-run ----
const H = SHA(777)
await t('fixupFrom: refused outside stage wholeBranch, with a bad sha or an unknown repo', async () => {
  assert.match(await argErr({ fixupFrom: { '/r/one': H }, workstreams: [ws('a')] }), /fixupFrom.*wholeBranch/)
  assert.match(await argErr({ stage: 'wholeBranch', fixupFrom: { '/r/one': 'xyz' }, workstreams: [ws('a')] }), /fixupFrom/)
  assert.match(await argErr({ stage: 'wholeBranch', fixupFrom: { '/r/two': H }, workstreams: [ws('a')] }), /fixupFrom.*\/r\/two/)
  assert.match(await argErr({ stage: 'wholeBranch', fixupFrom: H, workstreams: [ws('a')] }), /fixupFrom/)
  assert.equal(await argErr({ stage: 'wholeBranch', fixupFrom: { '/r/one/': H }, workstreams: [ws('a')] }), '') })
await t('fixupFrom: the scoped repo skips the integrated review and validates only the delta; an unlisted repo runs full', async () => {
  const { r, all, order } = await go({ stage: 'wholeBranch', decisionLog: '/t/d.md', fixupFrom: { '/r/one': H }, workstreams: [ws('a'), ws('b', { repo: '/r/two' })] }, {})
  assert(!has(order, 'one review') && has(order, 'two review'), order.join(', '))
  assert(all['one validate'][0].includes(`${H}..origin/f`) && !all['two validate'][0].includes(H), 'the validator judges the delta')
  assert(all['one validate'][0].includes('merge-base --is-ancestor'), 'a sha off the branch falls back to the whole branch')
  for (const L of ['contracts', 'drift', 'one docs']) assert(all[L][0].includes(`${H}..origin/f`), `${L} is told the scope`)
  assert(r.repos.every(x => x.verdict === 'pass'), JSON.stringify(r.repos.map(x => x.verdict)))
  assert(/skipped: scoped fix-up re-run/.test(r.repos.find(x => x.repo === '/r/one').seams)) })
await t('fixupFrom: check-args passes it with a warning that the first re-run after a code fix-up stays full', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'check43-'))
  try {
    const f = join(dir, 'a.json')
    writeFileSync(f, JSON.stringify({ skillDir: '/s', stage: 'wholeBranch', fixupFrom: { '/r/one': H }, workstreams: [ws('a')] }))
    const res = spawnSync(process.execPath, [fileURLToPath(new URL('../check-args.mjs', import.meta.url)), f], { encoding: 'utf8' })
    assert.equal(res.status, 0, res.stdout + res.stderr)
    assert(/WARN fixupFrom/.test(res.stdout + res.stderr) && /first .*re-run after a code fix-up/.test(res.stdout + res.stderr), res.stdout + res.stderr)
    writeFileSync(f, JSON.stringify({ skillDir: '/s', stage: 'wholeBranch', workstreams: [ws('a')] }))
    assert(!/WARN/.test(spawnSync(process.execPath, [fileURLToPath(new URL('../check-args.mjs', import.meta.url)), f], { encoding: 'utf8' }).stdout))
  } finally { rmSync(dir, { recursive: true, force: true }) } })
await t('fixupFrom: documented with its rule', async () => {
  assert(/fixupFrom/.test(core) && /fixupFrom/.test(refs['args-and-sizing.md']))
  assert(/first `?wholeBranch`? re-run after a code fix-up/.test(core), 'SKILL.md states when it is barred') })

// ---- agent and coordinator text ----
const agentsDir = new URL('../../../agents/', import.meta.url)
await t('agents batch independent calls, keep commands short, write big output to a file', async () => {
  for (const a of ['implementer', 'reviewer', 'validator']) {
    const s = readFileSync(new URL(`${a}.md`, agentsDir), 'utf8')
    assert(/independent reads and commands in one turn/.test(s) && /short/.test(s) && /to a file/.test(s), a)
  } })
await t('the coordinator keeps results on disk and queries them with jq', async () => {
  assert(/jq/.test(core) && /jq/.test(refs['results.md'])) })

// ---- cost.mjs: per-agent calls, first-call context, read-only tool share ----
await t('cost.mjs: calls and first-call context per agent, and the share of read-only tool calls', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'check43-cost-'))
  try {
    const jl = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n'
    writeFileSync(join(dir, 'journal.jsonl'), jl([{ type: 'started', agentId: 'x', label: 'a implement', phase: 'Implement' }, { type: 'result', agentId: 'x' }, { type: 'started', agentId: 'y', label: 'a validate c1', phase: 'Review cycles' }, { type: 'result', agentId: 'y' }]))
    const u = (id, ctx, tools = []) => ({ type: 'assistant', message: { id, usage: { output_tokens: 1, input_tokens: ctx, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }, content: tools.map((name, i) => ({ type: 'tool_use', id: `${id}-${i}`, name, input: { secret: 1 } })) } })
    writeFileSync(join(dir, 'agent-x.jsonl'), jl([u('m1', 100, ['Read', 'Grep']), u('m1', 100, ['Read', 'Grep']), u('m2', 300, ['Bash']), u('m3', 400)]))
    writeFileSync(join(dir, 'agent-y.jsonl'), jl([u('n1', 50, ['Glob'])]))
    const c = cost(dir)
    assert.deepEqual(c.perAgent, [{ label: 'a implement', calls: 3, firstContext: 100, toolCalls: 3, readOnlyCalls: 2 }, { label: 'a validate c1', calls: 1, firstContext: 50, toolCalls: 1, readOnlyCalls: 1 }])
    assert.deepEqual(c.toolCalls, { total: 4, readOnly: 3, readOnlyShare: 0.75 })
  } finally { rmSync(dir, { recursive: true, force: true }) } })

if (fails.length) { console.error(fails.join('\n')); process.exit(1) }
console.log('check43 ok')
