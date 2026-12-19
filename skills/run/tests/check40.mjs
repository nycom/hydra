// check-args.mjs: a planner's emitted args run in workflow.js, the extra emit rules, the plan-dir hashes, seal freshness and the review-skip rule.
import { Run } from './run.mjs'
import assert from 'node:assert'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
const CA = fileURLToPath(new URL('../check-args.mjs', import.meta.url))
const FIX = fileURLToPath(new URL('fixture/args/', import.meta.url))
const sha = s => createHash('sha256').update(s).digest('hex')
const ca = (...a) => { const r = spawnSync(process.execPath, [CA, ...a], { encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr } }
const TMP = mkdtempSync(join(tmpdir(), 'check40-'))
let n = 0
const read = f => JSON.parse(readFileSync(f, 'utf8'))
const edit = (f, fn) => { const a = read(f); fn(a); writeFileSync(f, JSON.stringify(a, null, 2)) }
// a copy of the sealed plan dir, changed by fn(dir)
const plan = (fn = () => {}) => { const d = join(TMP, `plan${++n}`); cpSync(join(FIX, 'plan'), d, { recursive: true }); fn(d); return d }
// launch args: the golden plan's launch.json changed by fn(args)
const launch = fn => { const f = join(TMP, `launch${++n}.json`); const a = read(join(FIX, 'plan/launch.json')); fn(a); writeFileSync(f, JSON.stringify(a)); return f }
const structural = d => JSON.parse(ca(d, '--structural').out)
const fails = []
const t = async (name, fn) => { try { await fn() } catch (e) { fails.push(`${name}: ${e.message.split('\n').slice(0, 8).join(' ')}`) } }

// ---- <launch.json> ----
await t('1.1 the golden args pass', () => {
  const r = ca(join(FIX, 'plan/launch.json'))
  assert.deepEqual([r.code, r.out], [0, 'PASS\n'], r.out + r.err) })
await t('1.2 checks and smoke pass with a stub skillDir injected; workflow.js alone throws without one', async () => {
  const r = ca(join(FIX, 'checks-smoke.json'))
  assert.deepEqual([r.code, r.out], [0, 'PASS\n'], r.out + r.err)
  await assert.rejects(Run(read(join(FIX, 'checks-smoke.json')), null, null, () => {}, null), /skillDir/) })
await t('1.3 hot: null fails', () => {
  const r = ca(join(FIX, 'hot-null.json'))
  assert(r.code === 1 && r.out.includes('null at repos[0].hot'), r.out + r.err) })
await t('1.4 mixed repo path spellings fail, though workflow.js normalises its own copy', () => {
  const r = ca(join(FIX, 'mixed-repo.json'))
  assert(r.code === 1 && r.out.includes('"/repos/server/"') && r.out.includes('"/repos/server"'), r.out + r.err) })
await t('1.5 a ~/ spelling of the same repo fails', () => {
  const r = ca(launch(a => { a.repos[0].repo = '~/repos/server'; for (const w of a.workstreams) w.repo = w.repo.replace('/repos/server', `${homedir()}/repos/server`) }))
  assert(r.code === 1 && r.out.includes('"~/repos/server"'), r.out + r.err) })
await t('1.6 a workstream owning a hot path fails', () => {
  const r = ca(join(FIX, 'hot-path.json'))
  assert(r.code === 1 && r.out.includes('docs/api/') && !r.out.includes('src/api/profile/'), r.out + r.err) })
await t('1.7 hot globs: **/X matches at the root, a hot dir or one inside it fails, the repo\'s own hot list replaces the default', () => {
  const owns = (files, id = 'web-field') => ca(launch(a => { a.workstreams.find(w => w.id === id).files = files }))
  for (const f of ['README.md', 'pkg/README.md', 'docs/', 'docs/**', 'docs/api/x.md', 'pkg/openapi.v2.json', 'yarn.lock']) assert.equal(owns([f]).code, 1, f)
  for (const f of ['src/', 'pkg/', 'src/docs/x.md', 'src/gen/']) assert.deepEqual([owns([f]).code, f], [0, f])
  assert.equal(owns(['src/gen/types.ts'], 'srv-field').code, 1, 'server hot src/gen/**')
  assert.equal(ca(launch(a => { a.repos[0].hot = ['src/*.json']; a.workstreams[0].files = ['src/a/b.json'] })).code, 0, '* never crosses /') })
await t('1.7b a hot dir written as dir/ or a bare dir name catches what is inside it, as the merge backstop does', () => {
  const owns = (hot, files) => ca(launch(a => { a.repos[0].hot = [hot]; a.workstreams[0].files = files })).code
  for (const hot of ['generated/', 'generated']) for (const f of ['generated/', 'generated/types.ts', 'generated/sub/']) assert.equal(owns(hot, [f]), 1, `${hot} ${f}`)
  assert.equal(owns('generated/', ['src/generated/', 'generated.ts']), 0, 'outside the hot dir') })
await t('1.8 files on some workstreams only fails', () => {
  const r = ca(join(FIX, 'partial-files.json'))
  assert(r.code === 1 && r.out.includes('web-field') && !r.out.includes('srv-field'), r.out + r.err) })
await t('1.9 workflow.js\'s own error is printed verbatim', () => {
  const r = ca(launch(a => { a.workstreams[0].model = 'haiku' }))
  assert(r.code === 1 && r.out.split('\n').includes('workstream srv-field: model must be sonnet|opus'), r.out + r.err) })
await t('1.10 null anywhere fails', () => {
  const r = ca(launch(a => { a.workstreams[1].after = [null] }))
  assert(r.code === 1 && r.out.includes('null at workstreams[1].after[0]'), r.out + r.err) })
await t('1.11 usage and unreadable input exit 2 with one line on stderr', () => {
  for (const a of [[], [join(TMP, 'none.json')], [join(FIX, 'plan/launch.json'), '--structural'], [plan(d => rmSync(join(d, 'hydra-args.json'))), '--structural']]) {
    const r = ca(...a)
    assert(r.code === 2 && r.out === '' && r.err.trim().split('\n').length === 1, JSON.stringify([a, r])) } })
await t('1.12 a * glob that may overlap a sibling\'s entry prints workflow.js\'s WARN line and still passes; an after-ordered pair prints none', () => {
  const globbed = keep => launch(a => { const [s, c] = a.workstreams; if (!keep) delete c.after; s.files = ['src/api/*.ts']; c.files = ['src/api/x.ts'] })
  const r = ca(globbed(false))
  assert.deepEqual([r.code, r.out], [0, 'PASS\nWARN files: workstreams srv-field and srv-client may overlap on src/api/*.ts and src/api/x.ts: a glob is compared only by its literal prefix; list exact paths, or order one after the other\n'], r.out + r.err)
  assert.deepEqual(ca(globbed(true)).out, 'PASS\n') })

// ---- --hot ----
await t('2.1 --hot prints the literal workflow.js gives its agents', async () => {
  const r = ca('--hot')
  assert.equal(r.code, 0, r.err)
  const prompts = []
  await Run(read(join(FIX, 'hot-path.json')), async p => { prompts.push(p); throw new Error('stop') }, fs => Promise.all(fs.map(f => f().catch(() => null))), () => {}, { spent: () => 0, remaining: () => Infinity }).catch(() => {})
  const given = prompts.join('\n').match(/Shared files are never yours to commit: (.*?)\. Regenerate/)?.[1]
  assert(given, 'the implement prompt names the shared files')
  assert.deepEqual(JSON.parse(r.out), given.split(', ')) })

// ---- <plan dir> --structural ----
await t('3.1 --structural prints one JSON line with the D-008 hashes', () => {
  const d = join(TMP, `tiny${++n}`)
  mkdirSync(d)
  writeFileSync(join(d, 'hydra-args.json'), '{"cycles":2,"workstreams":[{"id":"a","humanCheck":"x","files":["b/"]}],"acceptance":"/p/c.md"}')
  const r = ca(d, '--structural')
  assert.deepEqual([r.code, r.out], [0, `{"structuralSha":"${sha('{"acceptance":"/p/c.md","workstreams":[{"files":["b/"],"id":"a"}]}')}","casesSha":"","decisionsLines":0,"decisionsPrefixSha":"${sha('')}"}\n`], r.err)
  for (const [text, lines] of [['a\nb', 2], ['a\nb\n', 2], ['a\n\n', 2]]) {
    writeFileSync(join(d, 'decisions.md'), text)
    assert.deepEqual([structural(d).decisionsLines, structural(d).decisionsPrefixSha], [lines, sha(text.split('\n').slice(0, lines).join('\n'))], JSON.stringify(text)) }
  writeFileSync(join(d, 'cases.md'), 'x\n')
  assert.equal(structural(d).casesSha, sha('x\n')) })
await t('3.2 the sealed plan\'s hashes are the ones its review recorded', () => {
  const { model, agent, findings, ...hashes } = read(join(FIX, 'plan/review.json'))
  assert.deepEqual(structural(join(FIX, 'plan')), hashes) })
const BASE = structural(join(FIX, 'plan')).structuralSha
await t('3.3 a brief wording change keeps structuralSha', () => {
  const d = plan(d => { appendFileSync(join(d, 'briefs/srv-field.md'), 'Keep the field optional.\n'); edit(join(d, 'launch.json'), a => { a.workstreams[0].brief += ' Keep it optional.' }) })
  assert.equal(structural(d).structuralSha, BASE) })
await t('3.4 a change to ids, files, after or hot changes structuralSha', () => {
  for (const [what, fn] of [['id', a => { a.workstreams[2].id = 'web-form' }], ['files', a => { a.workstreams[0].files.push('src/db/') }],
    ['after', a => { delete a.workstreams[1].after }], ['hot', a => { a.repos[0].hot.pop() }]])
    assert.notEqual(structural(plan(d => edit(join(d, 'hydra-args.json'), fn))).structuralSha, BASE, what) })
await t('3.5 approval-card keys do not change structuralSha', () => {
  const d = plan(d => edit(join(d, 'hydra-args.json'), a => {
    Object.assign(a, { cycles: 3, maxCycles: 6, tokenBudget: 5000000, tokenReserve: 100000, localOnly: false })
    delete a.workstreams[2].humanCheck; a.workstreams[0].humanCheck = 'open /api/profile; the field is returned' }))
  assert.equal(structural(d).structuralSha, BASE) })

// ---- <plan dir> ----
await t('4.1 the sealed, reviewed plan: args pass, seal fresh, review skipped', () => {
  const r = ca(plan())
  assert.deepEqual([r.code, r.out], [0, 'args: PASS\nseal: fresh\nplan review: skip\n'], r.err) })
await t('4.2 launch.json edited after sealing makes the seal stale', () => {
  const r = ca(plan(d => edit(join(d, 'launch.json'), a => { a.workstreams[0].brief += ' Also log it.' })))
  assert.deepEqual([r.code, r.out.split('\n')[1]], [0, 'seal: stale (launch.json)'], r.out + r.err) })
await t('4.3 no seal.json: seal none', () => {
  assert.equal(ca(plan(d => rmSync(join(d, 'seal.json')))).out.split('\n')[1], 'seal: none') })
await t('4.4 failing args: args FAIL with the reason, still three lines, exit 1', () => {
  const r = ca(plan(d => edit(join(d, 'launch.json'), a => { delete a.workstreams[1].files })))
  const lines = r.out.split('\n')
  assert(r.code === 1 && lines.length === 4 && /^args: FAIL .*srv-client/.test(lines[0]) && lines[1].startsWith('seal: ') && lines[2].startsWith('plan review: '), r.out + r.err) })
await t('4.6 a seal.json that does not list launch.json is stale', () => {
  for (const fn of [s => { delete s.files['launch.json'] }, s => { delete s.files }])
    assert.equal(ca(plan(d => edit(join(d, 'seal.json'), fn))).out.split('\n')[1], 'seal: stale (launch.json)') })
const review = fn => ca(plan(fn)).out.split('\n')[2]
await t('4.5 review-skip: skip only when every condition holds', () => {
  assert.equal(review(d => edit(join(d, 'review.json'), r => { r.agent = 'reviewer' })), 'plan review: skip', 'agent reviewer')
  assert.equal(review(d => appendFileSync(join(d, 'decisions.md'), 'D-003 | Limit | 40 characters. | source: user\n')), 'plan review: skip', 'appended decision')
  assert.equal(review(d => appendFileSync(join(d, 'briefs/web-field.md'), 'Keep the label short.\n')), 'plan review: skip', 'brief wording')
  for (const [what, fn] of [
    ['wrong model', d => edit(join(d, 'review.json'), r => { r.model = 'opus' })],
    ['wrong agent', d => edit(join(d, 'review.json'), r => { r.agent = 'general-purpose' })],
    ['structural change', d => edit(join(d, 'hydra-args.json'), a => { a.workstreams[0].files.push('src/db/') })],
    ['cases change', d => appendFileSync(join(d, 'cases.md'), '3. A 41-character nickname is rejected.\n')],
    ['edited earlier decision', d => writeFileSync(join(d, 'decisions.md'), readFileSync(join(d, 'decisions.md'), 'utf8').replace('40 characters', '30 characters'))],
    ['no review.json', d => rmSync(join(d, 'review.json'))],
    ['review.json without hashes', d => edit(join(d, 'review.json'), r => { for (const k of ['structuralSha', 'casesSha', 'decisionsLines', 'decisionsPrefixSha']) delete r[k] })]])
    assert.match(review(fn), /^plan review: run \(.+\)$/, what) })

rmSync(TMP, { recursive: true, force: true })
if (fails.length) { console.error(fails.join('\n')); process.exit(1) }
console.log('check-args checks ok')
