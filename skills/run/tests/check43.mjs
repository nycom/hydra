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
  assert.equal(r.workstreams[0].merged, true) })
await t('the default cap matches an explicit cycles 1, so a resume that passes the reported cycles keeps it', async () => {
  const d = await go({ workstreams: [ws('a', { model: 'opus' })] }, fixed), one = await go({ cycles: 1, workstreams: [ws('a', { model: 'opus' })] }, fixed)
  assert.deepEqual([d.r.cycles, d.r.maxCycles], [one.r.cycles, one.r.maxCycles])
  assert.equal((await go({ cycles: null, workstreams: [ws('a', { model: 'opus' })] }, fixed)).r.maxCycles, 4, 'converge keeps 4') })
await t('default cycles on a lite workstream: a blocker its validator files still gets a fix and a recheck', async () => {
  const { r, order } = await go({ workstreams: [ws('a')] }, { 'a validate c1': (p, k) => k === 1 ? { open: [F('v1-F1')] } : { verified: ['v1-F1'] } })
  assert.deepEqual(order.filter(L => L.startsWith('a ')), ['a implement', 'a validate c1', 'a fix c1', 'a validate c1', 'a merge'])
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
await t('a lone lite workstream on its untouched base still gets the integrated review; so does each repo of two such', async () => {
  const one = await go({ workstreams: [ws('a')] }, {})
  assert(has(one.order, 'one review'), one.order.join(', '))
  const two = await go({ workstreams: [ws('a'), ws('b', { repo: '/r/two' })] }, {})
  assert(has(two.order, 'one review') && has(two.order, 'two review'), two.order.join(', '))
  const opus = await go({ workstreams: [ws('a', { model: 'opus' })] }, {})
  assert(!has(opus.order, 'one review'), 'a reviewed lone workstream still skips it: ' + opus.order) })
await t('lite: false keeps the reviews on sonnet; opus is unchanged', async () => {
  for (const w of [ws('a', { lite: false }), ws('a', { model: 'opus' })]) {
    const { order } = await go({ workstreams: [w] }, {})
    assert(has(order, 'a review c1'), JSON.stringify(w) + ' ' + order)
  } })

await t('an explicit reviewModel keeps the review on a sonnet workstream', async () => {
  const { order } = await go({ workstreams: [ws('a', { reviewModel: 'fable' })] }, {})
  assert(has(order, 'a review c1'), order.join(', '))
  assert(!has((await go({ workstreams: [ws('a', { reviewModel: 'fable', lite: true })] }, {})).order, 'a review c1'), 'an explicit lite: true still drops it') })
await t('the integrated review names the lite workstreams and grills their merge diffs', async () => {
  const LINE = 'had no per-workstream review: review their merge diffs in full with the lenses below'
  const { all } = await go({ workstreams: [ws('a'), ws('b', { model: 'opus' }), ws('c')] }, {})
  const p = all['one review'][0]
  assert(p.includes(`a, c ${LINE}`), p.slice(0, 600))
  const reviewed = await go({ workstreams: [ws('a', { model: 'opus' }), ws('b', { model: 'opus' })] }, {})
  assert(!reviewed.all['one review'][0].includes(LINE), 'no lite workstream: no line')
  assert(p.length > reviewed.all['one review'][0].length + 200, 'the lite review carries the grilling lenses') })
await t('the lite clean-review validator files swallowed errors; its delta validator and a reviewed workstream\'s validator do not get the line', async () => {
  const LINE = 'A swallowed error in the range is a finding: an exception caught and silently turned into a default, a skip or a pass, unless the brief asks for that fallback.'
  const { all } = await go({ workstreams: [ws('a')] }, { 'a validate c1': (p, k) => k === 1 ? { open: [F('v1-F1')] } : { verified: ['v1-F1'] } })
  const [clean, delta] = all['a validate c1']
  assert(clean.includes(`so you are its only independent check. ${LINE}\n`), 'the lite clean-review validator')
  assert(!delta.includes(LINE), 'the delta validator')
  for (const w of [ws('a', { lite: false }), ws('a', { model: 'opus' })]) assert(!(await go({ workstreams: [w] }, {})).all['a validate c1'][0].includes(LINE), JSON.stringify(w)) })
// ---- fixupFrom: a scoped whole-branch re-run ----
const H = SHA(777), P = SHA(778)
const CF = (passed = { verdict: 'pass', sha: P, open: [], findings: [], questions: [], notes: [], escalations: [], churn: [] }) => ({ call: 1, workstreams: {}, repos: { '/r/one': { shared: [], passed } } })
await t('fixupFrom: refused outside stage wholeBranch, with a bad sha or an unknown repo', async () => {
  assert.match(await argErr({ fixupFrom: { '/r/one': H }, carryForward: CF(), resume: 'r', workstreams: [ws('a')] }), /fixupFrom.*wholeBranch/)
  assert.match(await argErr({ stage: 'wholeBranch', carryForward: CF(), fixupFrom: { '/r/one': 'xyz' }, workstreams: [ws('a')] }), /fixupFrom/)
  assert.match(await argErr({ stage: 'wholeBranch', carryForward: CF(), fixupFrom: { '/r/two': H }, workstreams: [ws('a')] }), /fixupFrom.*\/r\/two/)
  assert.match(await argErr({ stage: 'wholeBranch', carryForward: CF(), fixupFrom: H, workstreams: [ws('a')] }), /fixupFrom/)
  assert.match(await argErr({ stage: 'wholeBranch', fixupFrom: { '/r/one': H }, workstreams: [ws('a')] }), /fixupFrom.*carryForward/)
  assert.equal(await argErr({ stage: 'wholeBranch', carryForward: CF(), fixupFrom: { '/r/one/': H }, workstreams: [ws('a')] }), '') })
await t('fixupFrom: from the passed sha of the full-stage pass, or with none, the scoped validator fails a delta that is not docs-only', async () => {
  const DOCS_ONLY = /git diff --name-only .*\.\.origin\/f[^]*critical[^]*"fixupFrom"[^]*anything but docs/
  const fixedUp = CF({ ...CF().repos['/r/one'].passed, reviewedSha: H }) // the full stage's review saw H, its fix rounds moved the head to P
  for (const [cf, sha] of [[CF(), P], [CF(null), H], [fixedUp, H]]) {
    const { all } = await go({ stage: 'wholeBranch', carryForward: cf, fixupFrom: { '/r/one': sha }, workstreams: [ws('a')] }, {})
    assert(DOCS_ONLY.test(all['one validate'][0]), all['one validate'][0].slice(0, 900))
  }
  const modern = CF({ ...CF().repos['/r/one'].passed, finalSha: P }) // a pass that carries its finalSha
  const { all } = await go({ stage: 'wholeBranch', carryForward: modern, fixupFrom: { '/r/one': H }, workstreams: [ws('a')] }, {})
  assert(!/anything but docs/.test(all['one validate'][0]), 'a later pass\'s reviewedSha needs no docs-only check') })
await t('fixupFrom over a carried pass without finalSha (an older full stage): the docs-only check runs', async () => {
  const { all } = await go({ stage: 'wholeBranch', carryForward: CF(), fixupFrom: { '/r/one': H }, workstreams: [ws('a')] }, {})
  assert(/git diff --name-only [0-9a-f]+\.\.origin\/f[^]*anything but docs/.test(all['one validate'][0]), all['one validate'][0].slice(0, 900)) })
await t('fixupFrom: a carried passed of the wrong shape is refused on a wholeBranch re-run', async () => {
  assert.match(await argErr({ stage: 'wholeBranch', carryForward: CF({ sha: 'zz' }), fixupFrom: { '/r/one': H }, workstreams: [ws('a')] }), /carryForward\.repos \/r\/one: passed must be/)
  assert.equal(await argErr({ stage: 'wholeBranch', carryForward: CF({ sha: 'zz' }), workstreams: [ws('a')] }), '', 'an unscoped re-run does not read the carried passes')
  for (const f of ['reviewedSha', 'finalSha']) assert.match(await argErr({ stage: 'wholeBranch', carryForward: CF({ [f]: 'zz' }), fixupFrom: { '/r/one': H }, workstreams: [ws('a')] }), new RegExp(`${f} empty or a 7-40 hex sha`)) })
await t('fixupFrom after a full pass with a fix round: the docs-only check lists the delta from the pass\'s latest head, never its pre-fix review head', async () => {
  // the full stage: the whole-branch validator files a major, fix round 1 moves the head, the recheck passes, the fix is promoted
  const wbMajor = { 'one validate': () => ({ verdict: 'fail', findings: [F('V-F1')] }), 'one recheck r1': () => ({ verified: ['V-F1'] }), 'one docs': () => ({ sha: SHA(900), files: ['README.md'] }) }
  const two = [ws('a', { model: 'opus' }), ws('b', { model: 'opus' })] // two merges: the integrated review runs
  const full = await go({ workstreams: two }, wbMajor)
  const passed = full.r.carryForward.repos['/r/one'].passed
  assert(passed && passed.reviewedSha && passed.sha && passed.reviewedSha !== passed.sha, 'the fix round moved the head past the review: ' + JSON.stringify(passed && [passed.reviewedSha, passed.sha]))
  assert.equal(passed.finalSha, SHA(900), 'the carried pass holds the finalSha the docs promote left')
  for (const since of [passed.reviewedSha, passed.sha, passed.finalSha]) {
    const { all } = await go({ stage: 'wholeBranch', carryForward: full.r.carryForward, fixupFrom: { '/r/one': since }, workstreams: two }, {})
    const p = all['one validate'][0]
    assert(p.includes(`git diff --name-only ${SHA(900)}..origin/f`) && /anything but docs/.test(p), `${since}: ` + p.slice(0, 1200))
  }
  // a carried repo key with a trailing slash still finds its pass
  const slash = { ...full.r.carryForward, repos: { '/r/one/': full.r.carryForward.repos['/r/one'] } }
  const { all } = await go({ stage: 'wholeBranch', carryForward: slash, fixupFrom: { '/r/one': passed.reviewedSha }, workstreams: two }, {})
  assert(all['one validate'][0].includes(`git diff --name-only ${SHA(900)}..origin/f`)) })
await t('the docs-only check names its glob, and code-read markdown is not docs', async () => {
  const { all } = await go({ stage: 'wholeBranch', carryForward: CF(), fixupFrom: { '/r/one': P }, workstreams: [ws('a')] }, {})
  assert(all['one validate'][0].includes('anything but docs (*.md, docs/**, README*, CHANGELOG*; a file the code reads or ships as behaviour, such as a prompt, agent, template or skill file, is not docs)'), all['one validate'][0]) })
await t('a pass whose integrated review ran returns the sha it covered; a skipped one returns none', async () => {
  const full = await go({ stage: 'wholeBranch', workstreams: [ws('a')] }, {})
  assert(/^[0-9a-f]{40}$/.test(full.r.repos[0].reviewedSha), JSON.stringify(full.r.repos[0].reviewedSha))
  const scoped = await go({ stage: 'wholeBranch', carryForward: CF(), fixupFrom: { '/r/one': H }, workstreams: [ws('a')] }, {})
  assert.equal(scoped.r.repos[0].reviewedSha, '') })
await t('fixupFrom: the scoped repo skips the integrated review and validates only the delta; an unlisted repo runs full', async () => {
  const { r, all, order } = await go({ stage: 'wholeBranch', decisionLog: '/t/d.md', carryForward: CF(), fixupFrom: { '/r/one': H }, workstreams: [ws('a'), ws('b', { repo: '/r/two' })] }, {})
  assert(!has(order, 'one review') && has(order, 'two review'), order.join(', '))
  assert(all['one validate'][0].includes(`${H}..origin/f`) && !all['two validate'][0].includes(H), 'the validator judges the delta')
  assert(all['one validate'][0].includes('merge-base --is-ancestor'), 'a sha off the branch falls back to the whole branch')
  assert(all['one validate'][0].includes('sections 1, 2 and 5 run in full'), 'gate, hygiene and smoke stay full')
  for (const L of ['contracts', 'drift', 'one docs']) {
    assert(all[L][0].includes(`${H}..origin/f`), `${L} is told the scope`)
    assert(!all[L][0].includes('undefined') && !/\/r\/two up to/.test(all[L][0]), `${L}: the note lists only the scoped repo`)
  }
  assert(all.contracts[0].includes('check every wire contract a delta touches, and read both sides of it in full at the pinned heads'), all.contracts[0])
  assert(/read [^.]* in full/.test(all.drift[0].split('Scoped fix-up re-run')[1] || ''), 'the drift audit scopes its hunt, not its reading')
  assert(r.repos.every(x => x.verdict === 'pass'), JSON.stringify(r.repos.map(x => x.verdict)))
  assert(/skipped: scoped fix-up re-run/.test(r.repos.find(x => x.repo === '/r/one').seams)) })
await t('fixupFrom: a validator critical on fixupFrom fails the repo before any fix round', async () => {
  const refuse = { 'one validate': () => ({ verdict: 'fail', findings: [F('V-F1', 'critical', 'fixupFrom')] }) }
  const { r, order } = await go({ stage: 'wholeBranch', carryForward: CF(), fixupFrom: { '/r/one': P }, workstreams: [ws('a')] }, refuse)
  assert(!order.some(L => / fix r\d/.test(L)), order.join(', '))
  const one = r.repos[0]
  assert.equal(one.verdict, 'fail')
  assert(one.escalations.some(e => e === 'fixupFrom refused for /r/one: issue V-F1; re-run stage wholeBranch without fixupFrom'), JSON.stringify(one.escalations))
  const full = await go({ stage: 'wholeBranch', carryForward: CF(), workstreams: [ws('a')] }, refuse)
  assert(has(full.order, 'one fix r1'), 'an unscoped run keeps its fix loop: ' + full.order) })
await t('fixupFrom: a fix-up of a fix-up runs on delta validation only, from the last full pass\'s reviewedSha', async () => {
  const modern = CF({ ...CF().repos['/r/one'].passed, reviewedSha: SHA(776), finalSha: P })
  const X1 = SHA(1111), X2 = SHA(2222)
  const w1 = await go({ stage: 'wholeBranch', carryForward: modern, workstreams: [ws('a')] }, { 'one review': () => ({ headSha: X1 }), 'one validate': () => ({ sha: X1 }) })
  assert.equal(w1.r.repos[0].reviewedSha, X1)
  assert(!('carryForward' in w1.r), 'a wholeBranch result hands no carryForward')
  const later = { stage: 'wholeBranch', carryForward: modern, fixupFrom: { '/r/one': X1 }, workstreams: [ws('a')] } // every later fix-up keeps these args
  const { r, all, order } = await go(later, { 'one validate': () => ({ sha: X2 }) })
  const p = all['one validate'][0]
  assert(!has(order, 'one review'), order.join(', '))
  assert(p.includes(`merge-base --is-ancestor ${X1} origin/f`) && p.includes(`${X1}..origin/f`) && p.includes('sections 1, 2 and 5 run in full'), p.slice(0, 900))
  assert(!/anything but docs/.test(p), 'a code delta needs no docs-only check after a later full pass')
  assert(all['one docs'][0].includes(`${X1}..origin/f`))
  assert.equal(r.repos[0].verdict, 'pass'); assert.equal(r.repos[0].reviewedSha, '')
  assert.match(await argErr({ ...later, fixupFrom: { '/r/one': '' } }), /fixupFrom \/r\/one: a 7-40 hex sha/)
  for (const bad of [{ verdict: 'fail' }, { sha: '' }]) assert.match(await argErr({ ...later, carryForward: CF({ ...modern.repos['/r/one'].passed, ...bad }) }), /carryForward\.repos \/r\/one: passed must be/)
  const refused = await go(later, { 'one validate': () => ({ verdict: 'fail', findings: [F('V-F1', 'critical', 'fixupFrom')] }) })
  assert(!refused.order.some(L => / fix r\d/.test(L)), refused.order.join(', '))
  assert(refused.r.repos[0].escalations.includes('fixupFrom refused for /r/one: issue V-F1; re-run stage wholeBranch without fixupFrom')) })
await t('fixupFrom: check-args passes it with a warning that code fix-ups re-run full until a full wholeBranch re-run passes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'check43-'))
  try {
    const f = join(dir, 'a.json')
    writeFileSync(f, JSON.stringify({ skillDir: '/s', stage: 'wholeBranch', carryForward: CF(), fixupFrom: { '/r/one': H }, workstreams: [ws('a')] }))
    const res = spawnSync(process.execPath, [fileURLToPath(new URL('../check-args.mjs', import.meta.url)), f], { encoding: 'utf8' })
    assert.equal(res.status, 0, res.stdout + res.stderr)
    assert(/WARN fixupFrom/.test(res.stdout + res.stderr) && /code fix-ups re-run full until a full wholeBranch re-run passes/.test(res.stdout + res.stderr) && /later scoped re-runs keep it/.test(res.stdout + res.stderr), res.stdout + res.stderr)
    writeFileSync(f, JSON.stringify({ skillDir: '/s', stage: 'wholeBranch', workstreams: [ws('a')] }))
    assert(!/WARN/.test(spawnSync(process.execPath, [fileURLToPath(new URL('../check-args.mjs', import.meta.url)), f], { encoding: 'utf8' }).stdout))
    // cycles: null (converge) and carryForward's passed: null are the documented ways to ask; every other null is refused
    for (const [a, ok] of [[{ cycles: null }, true], [{ stage: 'wholeBranch', carryForward: CF(null), fixupFrom: { '/r/one': H } }, true], [{ maxCycles: null }, false], [{ cycles: 1, wbRounds: null }, false]]) {
      writeFileSync(f, JSON.stringify({ skillDir: '/s', workstreams: [ws('a')], ...a }))
      const out = spawnSync(process.execPath, [fileURLToPath(new URL('../check-args.mjs', import.meta.url)), f], { encoding: 'utf8' })
      assert.equal(out.status, ok ? 0 : 1, JSON.stringify(a) + ' ' + out.stdout + out.stderr)
      if (!ok) assert(/null at /.test(out.stdout), out.stdout)
    }
    writeFileSync(f, JSON.stringify({ skillDir: '/s', workstreams: [ws('a', { lite: null })] }))
    assert(/null at workstreams\[0\]\.lite/.test(spawnSync(process.execPath, [fileURLToPath(new URL('../check-args.mjs', import.meta.url)), f], { encoding: 'utf8' }).stdout), 'a nested null is still refused')
  } finally { rmSync(dir, { recursive: true, force: true }) } })
await t('fixupFrom: documented with its rule', async () => {
  assert(/fixupFrom/.test(core) && /fixupFrom/.test(refs['args-and-sizing.md']))
  assert(/Code fix-ups re-run full until a full re-run passes/.test(core) && /scoped ones keep it/.test(core), 'SKILL.md states when it is barred')
  for (const [f, text] of [['SKILL.md', core], ['args-and-sizing.md', refs['args-and-sizing.md']]]) assert(!/first re-run after any code fix-up is always full/.test(text), `${f} keeps the old rule`)
  const row = refs['args-and-sizing.md'].split('\n').find(l => l.startsWith('| `fixupFrom` |'))
  assert(row && !/no code fix-up since/.test(row), 'the args row drops the old rule')
  for (const re of [/until such a `wholeBranch` re-run has passed/, /fix-up of a fix-up/, /Later scoped re-runs keep that sha/, /Never name a scoped pass's own sha/, /leave `fixupFrom` out/]) assert(re.test(row), `the args row: ${re}`)
  assert(/every later scoped re-run keeps/.test(refs['results.md']), 'results.md: the sha is kept')
  assert(/reviewedSha/.test(core) && /reviewedSha/.test(refs['results.md']))
  assert(!/cycles: 2,/.test(core) && /omit[^\n]*default 1/.test(core), 'the call template omits cycles for the default') })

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
