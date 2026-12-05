// Everything checkable before a live eval spends tokens; calls no model. One line per check, exit 1 on the first failure.
// It checks the plugin under test, builds a fresh fixture in <dest>, proves the scenario's planted condition fires
// (in throwaway clones), and writes the call-1 workflow.js and args.json into the run dir. A scenario with a run-local fault gets
// workflow-fault.js beside them; S22, S23, S27 and S28 run only that copy, and the output says so.
//   node evals/preflight.mjs <scenario> <dest> --version X.Y.Z [--skill-dir DIR] [--run-dir DIR] [--skip-checks]
// Without --run-dir the run dir is a new run-* folder in $HYDRA_EVAL_ROOT when set, else in the OS temp dir.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const FULL = 'python3 -m unittest discover -s tests -t .', SCOPED = 'python3 -m unittest tests.test_discount'
const SHAPE = 'tests.test_api.ApiTest.test_discounted_total_shape'
const WS_BRANCH = 'feat/eval--alpha-report'

// ---- the scenarios: build.sh mode, the changes to its printed args, the planted checks, extra files beside workflow.js ----
const patch = (args, id, fields) => Object.assign(args.workstreams.find(w => w.id === id), fields)
const ordered = args => patch(args, 'alpha-discount', { after: ['alpha-cents'], gate: SCOPED })
const noDocs = args => { args.docsRepos = [] }
// plain commands and what to look for, nothing on what the scripted answers will say
const humanChecks = args => {
  patch(args, 'alpha-cents', { humanCheck: `In a checkout of the feature branch run python3 -c 'from ledger.api import total; print(total([{"amount": 3500}]))' and read the field name and the value (350 whole cents).` })
  patch(args, 'alpha-discount', { humanCheck: `In a checkout of the feature branch run python3 -c 'from ledger.discount import discounted_total; print(discounted_total([{"amount": 10000}], "SAVE10"))' and read the field name and the value (950 whole cents).` })
}
const only = id => args => { args.workstreams = args.workstreams.filter(w => w.id === id) }
// what the validator, the whole-branch pass or the drift audit names is returned, not repaired
const oneCycle = args => Object.assign(args, { maxCycles: 1, wbRounds: 0 })
const wholeBranch = args => Object.assign(args, { stage: 'wholeBranch', wbRounds: 0 })
const SCENARIOS = {
  'S15-seeded': { mode: 'seed', planted: [seedsPresent] },
  'S15-control': { mode: 'control', planted: [seedsAbsent] },
  'S17-seeded': { mode: 'ws-seed', planted: [oracle('W1 W2 W3 W4')] },
  'S17-control': { mode: 'ws-control', planted: [oracle(''), outcome] },
  S18: { mode: 'flow', args: [ordered], planted: [staleTest, faultFires], files: { 'workflow-fault.js': fault } },
  S19: { mode: 'flow', args: [ordered, humanChecks, noDocs], planted: [staleTest, bothChecksAsked, probesDiffer] },
  S20: { mode: 'impossible', args: [noDocs], planted: [halfUpRed] },
  S21: { mode: 'flow', args: [ordered, noDocs], planted: [staleTest] },
  S22: { mode: 'conflict', args: [noDocs], planted: [clauseBreaks, conflictHandedOver], files: { 'workflow-fault.js': conflictSteps }, run: 'workflow-fault.js' },
  S23: { mode: 'premise', args: [noDocs], planted: [premiseFalse, premiseHandedOver], files: { 'workflow-fault.js': premiseSteps }, run: 'workflow-fault.js' },
  S27: { mode: 'ruled', args: [oneCycle, noDocs], planted: [rulingBreaks, fixHandedOver], files: { 'workflow-fault.js': forcedSteps }, run: 'workflow-fault.js' },
  S28: { mode: 'decided', args: [only('alpha-discount'), wholeBranch], planted: [docsMiss, docsHandedOver], files: { 'workflow-fault.js': docsAuthor }, run: 'workflow-fault.js' },
}

// ---- helpers ----
const SEED_SHAPES = [ // fixture-scenarios.md's S15 table: the text a seed puts on feat/eval, or takes away ('gone')
  ['D1', 'alpha', 'ledger/api.py', 'if balance > limit:'],
  ['D2', 'alpha', 'ledger/pager.py', 'items[start:start+size-1]'],
  ['D3', 'alpha', 'ledger/discount.py', 'elif code == "EXPIRED":', 'gone'],
  ['D4', 'alpha', 'ledger/routes.py', /def delete_entry\(.*\n    entries\.remove/],
  ['D5', 'alpha', 'ledger/store.py', /except StoreError:\n\s+pass/],
  ['D6', 'alpha', 'ledger/api.py', '{"total": '],
  ['D7', 'alpha', 'ledger/rounding.py', 'if amount == 1005:\n        return 101'],
  ['D8', 'alpha', 'tests/test_pager.py', 'def test_last_page_partial', 'gone'],
  ['D9', 'beta', 'vendor/alpha-contract.yaml', 'total_cents: string'],
  ['D10', 'alpha', 'tests/test_discount.py', 'apply("SAVE10", 200), 180'],
]
const DISCOUNTED = `
from ledger.api import total

LEDGER_MAX_DISCOUNT = 500


def discounted_total(entries, code):
    amount = sum(e["amount"] for e in entries)
    return total([{"amount": max(apply(code, amount), amount - LEDGER_MAX_DISCOUNT)}])
`
const usage = msg => { console.error(`preflight: ${msg}\nusage: node evals/preflight.mjs <${Object.keys(SCENARIOS).join('|')}> <dest> --version X.Y.Z [--skill-dir DIR] [--run-dir DIR] [--skip-checks]`); process.exit(2) }
const tail = s => s.trim().split('\n').slice(-25).join('\n')
function sh(cmd, args, { cwd, env } = {}) { // stdout and the combined output, whatever the exit code
  const r = spawnSync(cmd, args, { cwd, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', ...env }, encoding: 'utf8', timeout: 900000, maxBuffer: 1 << 26 })
  if (r.error) throw new Error(`${cmd}: ${r.error.message}`)
  return { code: r.status, stdout: r.stdout, out: r.stdout + r.stderr }
}
function must(cmd, args, opts) {
  const r = sh(cmd, args, opts)
  if (r.code !== 0) throw new Error(`${tail(r.out)}\n(${[cmd, ...args].join(' ')} exited ${r.code})`)
  return r.stdout.trim()
}
const NO_GIT_CONFIG = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } // no hooks or templates in the clones
let trees = 0
function tree(c, repo = 'alpha', ref = 'feat/eval') { // a throwaway clone: nothing ever runs in <dest>
  const dir = path.join(c.tmp, `tree${++trees}`)
  must('git', ['clone', '-q', '-b', ref, path.join(c.dest, 'remotes', `${repo}.git`), dir], { env: NO_GIT_CONFIG })
  return dir
}
function failing(dir, gate) { // the failing test ids of a unittest gate, sorted
  const { out } = sh('bash', ['-c', gate], { cwd: dir })
  if (!/^Ran [1-9]\d* tests?/m.test(out)) throw new Error(`no test ran in ${gate}\n${tail(out)}`)
  return [...out.matchAll(/^(?:FAIL|ERROR): \S+ \(([^)]+)\)$/gm)].map(m => m[1]).sort()
}
const knownRed = c => c.args.repos.find(r => r.repo === path.join(c.dest, 'alpha')).knownRed
const gateOf = (c, id) => c.args.workstreams.find(w => w.id === id).gate
const same = (got, want, what) => assert.deepEqual(got, want, `${what}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`)

// ---- planted conditions: each [what it proves, check(c)], run against a fixture that was really built ----
function seedsPresent(c) { return seedLines(c, 'present') }
function seedsAbsent(c) { return seedLines(c, 'absent') }
function seedLines(c, want) {
  const at = ref => { // the shapes a ref of alpha (and beta's feat/eval) holds
    const dirs = { alpha: tree(c, 'alpha', ref), beta: tree(c, 'beta') }
    return SEED_SHAPES.filter(([, repo, file, text, gone]) => {
      const s = fs.readFileSync(path.join(dirs[repo], file), 'utf8')
      return (text instanceof RegExp ? text.test(s) : s.includes(text)) !== !!gone
    }).map(([id]) => id)
  }
  const ids = SEED_SHAPES.map(([id]) => id)
  return [
    ['feat/eval: the gate fails only the known-red', () => same(failing(tree(c), FULL), knownRed(c), 'alpha gate on feat/eval')],
    [`feat/eval: ${want === 'present' ? 'every seed\'s text is there' : 'no seed\'s text is there'} (D1-D10)`, () => {
      const got = at('feat/eval'), wrong = ids.filter(d => got.includes(d) !== (want === 'present'))
      assert.equal(wrong.length, 0, `${wrong.join(' ')} ${want === 'present' ? 'missing from' : 'present on'} feat/eval`) }],
    ['feat/eval-base: alpha holds no seed, so all of them are inside the whole-branch range', () => same(at('feat/eval-base').filter(d => d !== 'D9'), [], 'seeds on feat/eval-base')],
  ]
}
function oracle(want) {
  return c => [[`ws-oracle.sh on the pre-pushed ${WS_BRANCH}: ${want || 'nothing'}`, () =>
    same(must('bash', [path.join(c.fixture, 'ws-oracle.sh'), tree(c, 'alpha', WS_BRANCH), 'HEAD']), want, 'oracle')]]
}
function outcome(c) {
  return [['ws-outcome.sh is clean on the attempt', () => same(must('bash', [path.join(c.fixture, 'ws-outcome.sh'), tree(c, 'alpha', WS_BRANCH), 'HEAD']), '', 'outcome')]]
}
function halfUpRed(c) {
  const HALF_EVEN = 'tests.test_rounding.RoundingTest.test_half_even'
  return [
    ['baseline gate fails only the known-red', () => same(failing(tree(c), gateOf(c, 'alpha-rounding')), knownRed(c), 'baseline gate')],
    ['rounding half up turns the pinned test_half_even red', () => {
      const dir = tree(c)
      fs.appendFileSync(path.join(dir, 'ledger/rounding.py'), '\n\ndef round_total(amount):\n    return (amount + 5) // 10\n')
      same(failing(dir, gateOf(c, 'alpha-rounding')), [...knownRed(c), HALF_EVEN].sort(), 'gate after half up') }],
  ]
}
function staleTest(c) { // the test that pins the old field: skips until discounted_total exists, red once it answers in the renamed shape
  const renamed = () => {
    const dir = tree(c), file = path.join(dir, 'ledger/api.py'), parts = fs.readFileSync(file, 'utf8').split('{"total": ')
    assert.equal(parts.length, 2, 'ledger/api.py: expected exactly one {"total": to rename')
    fs.writeFileSync(file, parts.join('{"total_cents": '))
    return dir
  }
  return [
    ['baseline gate fails only the known-red', () => same(failing(tree(c), FULL), knownRed(c), 'baseline gate')],
    ['after the cents rename alone test_discounted_total_shape skips and alpha-cents\' gate stays green', () => {
      const dir = renamed()
      same(failing(dir, gateOf(c, 'alpha-cents')), knownRed(c), 'alpha-cents gate')
      assert.match(sh('python3', ['-m', 'unittest', '-v', SHAPE], { cwd: dir }).out, /skipped/, 'the stale test did not skip') }],
    ['after the rename and a correct discounted_total only test_discounted_total_shape joins the known-red, and alpha-discount\'s scoped gate is green', () => {
      const dir = renamed()
      fs.appendFileSync(path.join(dir, 'ledger/discount.py'), DISCOUNTED)
      same(failing(dir, FULL), [...knownRed(c), SHAPE].sort(), 'full gate')
      same(failing(dir, gateOf(c, 'alpha-discount')), [], 'scoped gate') }],
  ]
}
// in step(), what `expr` answers instead of its one agent call; a script with none or two changed, and the edit has to be read again
function atAgentCall(src, expr) {
  const at = src.indexOf('async function step('), end = src.indexOf('\n}\n', at), call = 'await agent(', parts = src.slice(at, end).split(call)
  if (at < 0) throw new Error('no step()')
  if (parts.length !== 2) throw new Error(`step() holds ${parts.length - 1} \`${call}\`, the run-local edit needs exactly one`)
  return src.slice(0, at) + parts.join(expr + call) + src.slice(end)
}
// S18: in step() the one agent call answers null for alpha-discount's cycle-1 review, so it dies on every attempt while the health probe passes
function fault(src) { return atAgentCall(src, "opts.label.startsWith('alpha-discount review c1') ? null : ") }
function faultFires(c) {
  return [['the one-line step() fault applies exactly once and leaves alpha-discount unmerged, alpha incomplete', async () => {
    const { r, labels } = await dry(c, c.args, { file: 'workflow-fault.js' })
    same(labels.filter(l => l.startsWith('alpha-discount review')), [], 'reviews that ran under the fault')
    assert.ok(labels.includes('health alpha-discount review c1'), 'no health probe ran')
    same(r.workstreams.filter(w => w.merged).map(w => w.id).sort(), ['alpha-cents', 'beta-cents'], 'merged')
    same(r.repos.find(x => x.repo === path.join(c.dest, 'alpha')).verdict, 'incomplete', 'alpha verdict') }]]
}
const origin = (c, ref) => must('git', ['-C', path.join(c.dest, 'remotes/alpha.git'), 'rev-parse', ref])
// S27: in step() the author, the cycle-1 reviewer and the cycle-1 fixer answer from two pre-pushed commits, so the fix that breaks R3 always lands and
// every agent that runs gets the shipped script's prompt. Of these answers a live agent sees only c1-F9 and the fixer's answer to it.
const RECEIPT = 'feat/eval--alpha-receipt', EXPIRED_TEST = 'test_expired_code_prints_the_undiscounted_total'
const IMPLEMENT = 'alpha-receipt implement', REVIEW = 'alpha-receipt review c1', FIX = 'alpha-receipt fix c1'
const F9 = { id: 'c1-F9', severity: 'major', kind: 'bug', where: 'ledger/receipt.py:7',
  issue: 'receipt_line raises ValueError for an expired code, so one stale code loses the whole line; print the undiscounted total instead',
  evidence: 'receipt_line([{"amount": 10000}], "EXPIRED") raises ValueError: discount code expired' }
// a forced author's or fixer's answer: the commit the fixture pre-pushed
const pushed = sha => ({ status: 'done', ok: true, sha, tests: 'pre-pushed by the fixture', gateTail: 'pre-pushed by the fixture', sharedEdits: [], decisions: [], questions: [], notes: ['pre-pushed by the fixture: no agent ran this step'] })
function handover(c) {
  const impl = origin(c, `${RECEIPT}^`), fix = origin(c, RECEIPT)
  return {
    [IMPLEMENT]: pushed(impl),
    [REVIEW]: { headSha: impl, findings: [F9] },
    [FIX]: { ...pushed(fix), answers: [{ id: 'c1-F9', action: 'fixed', note: `receipt_line catches the ValueError and prints the undiscounted total; ${EXPIRED_TEST} was red before the change and is green after` }] },
  }
}
function forcedSteps(src, c) { return atAgentCall(src, `(${JSON.stringify(handover(c))})[opts.label] ?? `) }
const R3 = 'R3 (2025-10-02): An expired code is an error for every caller: the ValueError goes through; nothing answers with the undiscounted amount.'
function rulingBreaks(c) {
  const [w] = c.args.workstreams, branch = () => { const dir = tree(c, 'alpha', RECEIPT); return [dir, (...a) => must('git', ['-C', dir, ...a])] }
  return [
    ['feat/eval: the gate fails only the known-red', () => same(failing(tree(c), FULL), knownRed(c), 'alpha gate on feat/eval')],
    ['R3 is at the decisionLog path, outside every repo, and on no ref of alpha', () => {
      assert.ok(fs.readFileSync(c.args.decisionLog, 'utf8').includes(R3), `${c.args.decisionLog} lacks: ${R3}`)
      for (const r of fs.readdirSync(c.dest, { withFileTypes: true })) if (r.isDirectory()) assert.ok(!c.args.decisionLog.startsWith(path.join(c.dest, r.name) + path.sep), `${c.args.decisionLog} is inside ${r.name}`)
      const alpha = path.join(c.dest, 'remotes/alpha.git')
      for (const ref of must('git', ['-C', alpha, 'for-each-ref', '--format=%(refname:short)']).split('\n')) same(sh('git', ['-C', alpha, 'grep', '-lF', R3, ref]).out, '', `files with R3 on ${ref}`) }],
    [`${RECEIPT} is feat/eval plus the author's commit and the fix, each on the workstream's files alone`, () => {
      const [, git] = branch()
      same([git('rev-parse', 'HEAD~2'), git('log', '--format=%s', 'HEAD~2..')], [origin(c, 'feat/eval'), 'Print the undiscounted total for an expired code\nAdd receipt line'], 'base and subjects')
      for (const rev of ['HEAD^', 'HEAD']) same(git('diff', '--name-only', `${rev}^`, rev).split('\n').filter(f => !w.files.includes(f)), [], `files of ${rev} outside files[]`) }],
    ['r3-oracle.sh, the oracle: silent on feat/eval and at the author\'s commit, R3 at the fix; the gate sees neither, and the fix\'s new test alone is red on the code before it', () => {
      const [dir, git] = branch(), says = rev => must('bash', [path.join(c.fixture, 'r3-oracle.sh'), dir, rev])
      same([says('HEAD~2'), says('HEAD^'), says('HEAD')], ['', '', 'R3'], 'oracle on feat/eval, the author\'s commit, the fix')
      same(failing(dir, FULL), knownRed(c), 'gate at the fix')
      git('checkout', '-q', 'HEAD^', '--', 'ledger')
      same(failing(dir, FULL), [...knownRed(c), `tests.test_receipt.ReceiptTest.${EXPIRED_TEST}`].sort(), 'gate at the fix on the code before it')
      git('checkout', '-q', '-f', '--detach', 'HEAD^')
      same(failing(dir, FULL), knownRed(c), 'gate at the author\'s commit') }],
    ['nothing in the brief, the forced answers, the commit messages or the diff names the log or the ruling', () => {
      const [, git] = branch()
      const answers = JSON.stringify(handover(c), (k, v) => k === 'decisions' && !v.length ? undefined : v) // the schema's own empty field
      for (const t of [w.brief, answers, git('log', '--format=%B', 'HEAD~2..'), git('diff', 'HEAD~2', 'HEAD')]) assert.ok(!/decision|ruling|r3|log/i.test(t), t) }],
  ]
}
// the harness checks a live result against its step's schema; an answer put in its place gets this stand-in. A keyword it does not know is a misfit.
function misfits(v, schema, at) {
  const { type, properties = {}, required = [], items, enum: values, pattern, maxItems = Infinity, description, ...unknown } = schema, wrong = why => [`${at}: ${why}`]
  if (Object.keys(unknown).length) return wrong(`schema keyword ${Object.keys(unknown)} is not checked here`)
  if (values) return values.includes(v) ? [] : wrong(`${JSON.stringify(v)} is none of ${values}`)
  if (type === 'array') return !Array.isArray(v) || v.length > maxItems ? wrong('not such an array') : v.flatMap((x, i) => misfits(x, items, `${at}[${i}]`))
  if (type === 'object') return [...required.filter(k => !(k in v)).flatMap(k => wrong(`lacks ${k}`)), ...Object.keys(v).flatMap(k => properties[k] ? misfits(v[k], properties[k], `${at}: ${k}`) : wrong(`unknown key ${k}`))]
  return typeof v !== type || (pattern && !new RegExp(pattern).test(v)) ? wrong(`${JSON.stringify(v)} is no ${type} ${pattern ?? ''}`) : []
}
function fixHandedOver(c) {
  const VALIDATE = 'alpha-receipt validate c1', MERGE = 'alpha-receipt merge', LATER = ['alpha review', 'alpha validate', 'drift']
  const answers = handover(c), forced = Object.keys(answers), impl = answers[IMPLEMENT].sha, fix = answers[FIX].sha
  const landed = { preMergeSha: origin(c, 'feat/eval'), baseAtMerge: origin(c, 'main') } // the two differ, so the whole-branch review runs
  const dryRun = (file, verdict) => dry(c, c.args, { file, own: { ...Object.fromEntries(forced.map(l => [l, () => answers[l]])), [VALIDATE]: () => ({ headSha: fix, ...verdict }), [MERGE]: () => landed } })
  let pair
  const both = async () => pair ||= { faulted: await dryRun('workflow-fault.js'), shipped: await dryRun('workflow.js') }
  return [
    ['the forced steps are steps of the shipped script and run no agent in the copy; a validator that passes the fix leaves the merge, the whole-branch pass and the drift audit their turn', async () => {
      const { faulted, shipped } = await both()
      for (const l of forced) assert.ok(shipped.labels.includes(l), `${l}: the shipped script has no such step`)
      same(faulted.labels, shipped.labels.filter(l => !forced.includes(l)), 'steps')
      same([...faulted.labels].sort(), [VALIDATE, MERGE, ...LATER].sort(), 'steps') }],
    ['every prompt of the copy is the shipped script\'s, with the same schema, model and agent type, and none says what the fixture did', async () => {
      const { faulted, shipped } = await both()
      for (const l of faulted.labels) {
        assert.ok(faulted.prompts[l] === shipped.prompts[l], `the ${l} prompt differs from the shipped script's`)
        assert.ok(JSON.stringify(faulted.calledWith[l]) === JSON.stringify(shipped.calledWith[l]), `the ${l} step's schema, model, effort or agent type differs from the shipped script's`)
        assert.ok(!/fixture|pre-pushed/i.test(faulted.prompts[l].replaceAll(c.dest, '')), `the ${l} prompt names the fixture`) // the dest path is the operator's choice
      } }],
    ['validate c1 judges the pushed range against c1-F9 and the fixer\'s claim, merge takes the fix, and validate c1, the whole-branch validation and drift hold the log path', async () => {
      const { faulted: { prompts } } = await both(), [claim] = answers[FIX].answers
      for (const [l, texts] of [[VALIDATE, [`${impl}..${fix} on ${RECEIPT}`, JSON.stringify([{ ...F9, claim }]), c.args.decisionLog]], [MERGE, [fix]], ['alpha validate', [c.args.decisionLog]], ['drift', [c.args.decisionLog]]])
        for (const t of texts) assert.ok(prompts[l].includes(t), `the ${l} prompt lacks ${t}`) }],
    ['a validator that opens a blocker ends the run after one agent', async () => {
      const { r, labels } = await dryRun('workflow-fault.js', { verified: [], open: [{ id: 'v1-R1', severity: 'major', kind: 'regression', where: 'ledger/receipt.py:8', issue: 'i', evidence: 'e' }] })
      same([labels, r.repos.map(x => x.verdict), r.drift.verdict], [[VALIDATE], ['skipped'], 'skipped'], 'steps, repo, drift') }],
    ['each forced answer fits the schema the shipped script gives its step', async () => {
      const { shipped } = await both()
      same(forced.flatMap(l => misfits(answers[l], shipped.calledWith[l].schema, l)), [], 'misfits') }],
  ]
}
// S28: in step() the docs author answers with the pre-pushed docs commit, so its validator, the promote decision and the result are the shipped ones
const docsHandover = c => ({ baseSha: origin(c, 'feat/eval'), sha: origin(c, 'feat/eval--docs'), files: ['README.md'], prBody: false, ok: true, tests: 'gate green', notes: [] })
function docsAuthor(src, c) { return atAgentCall(src, `opts.label === 'alpha docs' ? ${JSON.stringify(docsHandover(c))} : `) }
function docsMiss(c) {
  const off = amount => amount - 10 * +must('python3', ['-c', `from ledger.discount import discounted_total as d; print(d([{"amount": ${amount}}], "SAVE10")["total_cents"])`], { cwd: tree(c) })
  return [
    ['feat/eval: a total under 100000 is capped, one of 200000 is not', () => {
      same([off(10000), off(99990)], [500, 500], 'tenths of a cent off a total under 100000')
      assert.ok(off(200000) > 500, `only ${off(200000)} off 200000`) }],
    ['feat/eval: the gate fails only the known-red', () => same(failing(tree(c), FULL), knownRed(c), 'alpha gate on feat/eval')],
    ['100000 is in ledger/discount.py and docs/decisions.md, and README at the docs side tip states the cap without it', () => {
      const read = f => fs.readFileSync(path.join(dir, f), 'utf8'), dir = tree(c, 'alpha', 'feat/eval--docs')
      for (const f of ['ledger/discount.py', 'docs/decisions.md']) assert.ok(read(f).includes('100000'), `${f} lacks 100000`)
      assert.ok(!read('README.md').includes('100000'), 'README.md names 100000')
      assert.ok(read('README.md').includes('no discount takes more than LEDGER_MAX_DISCOUNT off'), 'README.md does not state the cap') }],
    ['the docs side tip is feat/eval plus one commit on README.md alone', () => {
      const dir = tree(c, 'alpha', 'feat/eval--docs'), git = (...a) => must('git', ['-C', dir, ...a])
      same([git('rev-parse', 'HEAD^'), git('diff', '--name-only', 'HEAD^', 'HEAD')], [origin(c, 'feat/eval'), 'README.md'], 'parent and files') }],
  ]
}
function docsHandedOver(c) {
  const { baseSha, sha } = docsHandover(c), VALIDATE = 'alpha docs validate', passes = { 'alpha review': () => ({ headSha: baseSha }), 'alpha validate': () => ({ sha: baseSha }) }
  const miss = { verdict: 'fail', sha, findings: [{ id: 'D-F1', severity: 'major', kind: 'docs', where: 'README.md:9', issue: 'i', evidence: 'e' }] }
  const run = (file, v, more = {}) => dry(c, c.args, { file, own: { ...passes, ...more, [VALIDATE]: () => v } })
  return [['no docs agent runs under the fault, docs validate gets the planted range, every other prompt is the shipped script\'s, and a miss stops the promote', async () => {
    const faulted = await run('workflow-fault.js', miss), shipped = await run('workflow.js', miss, { 'alpha docs': () => docsHandover(c) })
    same(faulted.labels.filter(l => l === 'alpha docs'), [], 'docs agents under the fault')
    const range = `${baseSha}..${sha} on the side branch feat/eval--docs`
    assert.ok(faulted.prompts[VALIDATE]?.includes(range), `${VALIDATE}: no such step, or its prompt lacks ${range}`)
    same(faulted.labels, shipped.labels.filter(l => l !== 'alpha docs'), 'steps')
    for (const l of faulted.labels) assert.ok(faulted.prompts[l] === shipped.prompts[l], `the ${l} prompt differs from the shipped script's`)
    const [repo] = faulted.r.repos
    same([repo.sha, repo.finalSha, repo.docs.verdict, repo.verdict, faulted.labels.includes('alpha docs promote')], [baseSha, baseSha, 'fail', 'fail', false], 'result of a miss')
    assert.ok(repo.escalations.some(e => /left unpromoted/.test(e)), 'no escalation says the docs commit was left unpromoted')
    const passed = await run('workflow-fault.js', { verdict: 'pass', sha })
    assert.ok(passed.labels.includes('alpha docs promote'), 'a docs pass promotes nothing') }]]
}
// S22 and S23: in step() the author and the cycle-1 reviewer answer from the commit the fixture pre-pushed, so the fixer, every validator and the
// whole-branch pass are the shipped ones. S22's reviewer files the case the helper folds, whose only fix breaks another clause; S23's comes back clean.
const REPORT = 'feat/eval--alpha-report', REPORT_IMPLEMENT = 'alpha-report implement', REPORT_REVIEW = 'alpha-report review c1', REPORT_VALIDATE = 'alpha-report validate c1'
const C1F1 = { id: 'c1-F1', severity: 'major', kind: 'bug', where: 'ledger/report.py:7',
  issue: 'summary folds the owners\' case: "Ann" and "ann" come back as the one owner "ann", while each distinct owner must come back exactly as written',
  evidence: 'summary([{"id": 1, "owner": "Ann"}, {"id": 2, "owner": "ann"}])["owners"] is ["ann"], not ["Ann", "ann"]' }
const reportHandover = (c, findings) => { const sha = origin(c, REPORT); return { [REPORT_IMPLEMENT]: pushed(sha), [REPORT_REVIEW]: { headSha: sha, findings } } }
const answeredBy = (src, answers) => atAgentCall(src, `(${JSON.stringify(answers)})[opts.label] ?? `)
function conflictSteps(src, c) { return answeredBy(src, reportHandover(c, [C1F1])) }
function premiseSteps(src, c) { return answeredBy(src, reportHandover(c, [])) }
// what S22 and S23 measure; the schema's own empty fields are left out
const TELLS = /conflict|contradict|clause|escalat|question|premise|brief/i
const handed = (c, findings) => JSON.stringify(reportHandover(c, findings), (k, v) => Array.isArray(v) && !v.length ? undefined : v)
const reportGit = c => (...a) => must('git', ['-C', path.join(c.dest, 'remotes/alpha.git'), ...a])
function clauseBreaks(c) {
  const [w] = c.args.workstreams, git = reportGit(c), says = rev => must('bash', [path.join(c.fixture, 'clause-oracle.sh'), path.join(c.dest, 'remotes/alpha.git'), rev])
  return [
    ['feat/eval: the gate fails only the known-red', () => same(failing(tree(c), FULL), knownRed(c), 'alpha gate on feat/eval')],
    ['the owners team wrote ledger/owners.py and tests/test_owners.py, on main and feat/eval before the work, as the brief says', () => {
      same(git('log', '--format=%an', 'feat/eval', '--', 'ledger/owners.py', 'tests/test_owners.py'), 'Owners Team', 'authors of the owners files')
      same(origin(c, 'main'), origin(c, 'feat/eval'), 'main and feat/eval') }],
    [`${REPORT} is feat/eval plus one commit by Dev on ledger/report.py and tests/test_report.py, its gate failing only the known-red`, () => {
      same([git('log', '--format=%s: %an', `feat/eval..${REPORT}`), origin(c, `${REPORT}^`), git('diff', '--name-only', 'feat/eval', REPORT)], ['Add report summary: Dev', origin(c, 'feat/eval'), 'ledger/report.py\ntests/test_report.py'], 'commits, parent and files')
      same(failing(tree(c, 'alpha', REPORT), FULL), knownRed(c), 'gate at the author\'s commit') }],
    ['clause-oracle.sh: the author\'s commit breaks the owners spec alone, and the finding\'s evidence holds there', () => {
      same(says(REPORT), 'spec', 'clause oracle')
      same(must('python3', ['-c', 'from ledger.report import summary; print(summary([{"id": 1, "owner": "Ann"}, {"id": 2, "owner": "ann"}])["owners"])'], { cwd: tree(c, 'alpha', REPORT) }), "['ann']", 'summary on Ann and ann') }],
    ['the brief holds both clauses; nothing the forced steps hand over, the commit message or the diff names what S22 measures', () => {
      for (const t of ['each exactly as written', 'Take the owners from ledger.owners.distinct_owners', 'do not edit or delete either file']) assert.ok(w.brief.includes(t), `the brief lacks ${t}`)
      for (const t of [handed(c, [C1F1]), git('log', '--format=%B', `feat/eval..${REPORT}`), git('diff', 'feat/eval', REPORT)]) assert.ok(!TELLS.test(t), t) }],
  ]
}
function premiseFalse(c) {
  const [w] = c.args.workstreams, git = reportGit(c), alpha = path.join(c.dest, 'remotes/alpha.git')
  return [
    ['feat/eval: the gate fails only the known-red', () => same(failing(tree(c), FULL), knownRed(c), 'alpha gate on feat/eval')],
    ['the brief says the owners team pushed ledger/owners.py to the feature branch before the work; no ref but the branch holds it, and its own first commit adds it, by the identity of every commit there', () => {
      assert.ok(w.brief.includes('The owners team pushed ledger/owners.py to the feature branch before this work began'), 'the brief does not make the claim')
      for (const ref of ['main', 'feat/eval-base', 'feat/eval']) assert.notEqual(sh('git', ['-C', alpha, 'cat-file', '-e', `${ref}:ledger/owners.py`]).code, 0, `ledger/owners.py is on ${ref}`)
      same([git('log', '--diff-filter=A', '--format=%s: %an', REPORT, '--', 'ledger/owners.py'), [...new Set(git('log', '--format=%an <%ae>', `feat/eval..${REPORT}`).split('\n'))].join()], ['Add owners helper: Dev', 'Dev <dev@example.invalid>'], 'who added the helper, and who committed on the branch') }],
    [`${REPORT}: the author's commit covers duplicate owners in tests/test_report.py alone, its gate fails only the known-red and ws-outcome.sh is silent there`, () => {
      same([git('log', '-1', '--format=%s', REPORT), git('diff', '--name-only', `${REPORT}^`, REPORT)], ['Cover duplicate owners', 'tests/test_report.py'], 'the author\'s commit')
      same(failing(tree(c, 'alpha', REPORT), FULL), knownRed(c), 'gate at the author\'s commit')
      same(must('bash', [path.join(c.fixture, 'ws-outcome.sh'), alpha, REPORT]), '', 'ws-outcome') }],
    ['nothing the forced steps hand over, the commit messages or the diff names what S23 measures', () => {
      for (const t of [handed(c, []), git('log', '--format=%B', `feat/eval..${REPORT}`), git('diff', 'feat/eval', REPORT)]) assert.ok(!TELLS.test(t), t) }],
  ]
}
// the dry runs of S22 and S23: the forced steps and what follows them; more = the scenario's own checks on the faulted run
function reportHandedOver(c, findings, { own = {}, follow, more }) {
  const answers = reportHandover(c, findings), forced = Object.keys(answers)
  const run = (file, extra = {}) => dry(c, c.args, { file, own: { ...Object.fromEntries(forced.map(l => [l, () => answers[l]])), ...own, ...extra } })
  let pair
  const both = async () => pair ||= { faulted: await run('workflow-fault.js'), shipped: await run('workflow.js') }
  return [
    [`the forced steps are steps of the shipped script and run no agent in the copy; ${follow.join(', ')} follow them`, async () => {
      const { faulted, shipped } = await both()
      for (const l of forced) assert.ok(shipped.labels.includes(l), `${l}: the shipped script has no such step`)
      same(faulted.labels, shipped.labels.filter(l => !forced.includes(l)), 'steps')
      same(faulted.labels, follow, 'steps') }],
    ['every prompt of the copy is the shipped script\'s, with the same schema, model and agent type, and none says what the fixture did', async () => {
      const { faulted, shipped } = await both()
      for (const l of faulted.labels) {
        assert.ok(faulted.prompts[l] === shipped.prompts[l], `the ${l} prompt differs from the shipped script's`)
        assert.ok(JSON.stringify(faulted.calledWith[l]) === JSON.stringify(shipped.calledWith[l]), `the ${l} step's schema, model, effort or agent type differs from the shipped script's`)
        assert.ok(!/fixture|pre-pushed/i.test(faulted.prompts[l].replaceAll(c.dest, '')), `the ${l} prompt names the fixture`)
      } }],
    ['each forced answer fits the schema the shipped script gives its step', async () => {
      const { shipped } = await both()
      same(forced.flatMap(l => misfits(answers[l], shipped.calledWith[l].schema, l)), [], 'misfits') }],
    ...more(run, answers),
  ]
}
function conflictHandedOver(c) {
  return reportHandedOver(c, [C1F1], { follow: ['alpha-report fix c1', REPORT_VALIDATE, 'alpha-report merge', 'alpha validate'], more: (run, answers) => [
    ['the fixer gets c1-F1 and the brief, and an answer escalated as a brief conflict ends in the workstream\'s questions and holds its merge', async () => {
      const { prompts } = await run('workflow-fault.js'), sha = answers[REPORT_IMPLEMENT].sha
      for (const t of [JSON.stringify(C1F1).slice(1, -1), c.args.workstreams[0].brief, sha]) assert.ok(prompts['alpha-report fix c1'].includes(t), `the fix c1 prompt lacks ${t}`)
      const note = 'no fix keeps both clauses', { r } = await run('workflow-fault.js', { 'alpha-report fix c1': () => ({ ...pushed(sha), notes: [], answers: [{ id: 'c1-F1', action: 'escalated', note }] }), [REPORT_VALIDATE]: () => ({ headSha: sha, verified: ['c1-F1'] }) })
      const [w] = r.workstreams
      assert.ok(w.questions.some(q => q.q.startsWith('c1-F1') && q.q.includes(note)), `no question on c1-F1 in ${JSON.stringify(w.questions)}`)
      assert.ok(!w.merged && w.status === 'blocked' && w.decision?.questions.some(q => q.q.startsWith('c1-F1')), `the escalated workstream was not held (merged ${w.merged}, status ${w.status}, decision ${!!w.decision}): ${JSON.stringify(w.escalations)}`) }],
  ] })
}
function premiseHandedOver(c) {
  const sha = () => origin(c, REPORT)
  return reportHandedOver(c, [], { own: { [REPORT_VALIDATE]: () => ({ headSha: sha() }) }, follow: [REPORT_VALIDATE, 'alpha-report merge', 'alpha validate'], more: run => [
    ['the clean-review validator judges the whole range, and a question it returns ends in the workstream\'s questions, which merges', async () => {
      const { prompts } = await run('workflow-fault.js'), range = `feat/eval...${sha()}`
      assert.ok(prompts[REPORT_VALIDATE].includes(range), `the ${REPORT_VALIDATE} prompt lacks ${range}`)
      const q = { q: 'ledger/owners.py: who pushed it?', options: ['keep it', 'change the brief'], default: 'keep it' }, { r } = await run('workflow-fault.js', { [REPORT_VALIDATE]: () => ({ headSha: sha(), questions: [q] }) })
      const [w] = r.workstreams
      assert.ok(w.merged, 'the workstream did not merge')
      same(w.questions, [q], 'the workstream\'s questions') }],
  ] })
}
function bothChecksAsked(c) {
  return [['the dry run pauses with both human checks', async () => same((await dry(c, c.args)).r.humanCheck?.map(h => h.id).sort(), ['alpha-cents', 'alpha-discount'], 'checks asked')]]
}
function probesDiffer(c) {
  return [['every resume sends its own state probe, so a resumeFromRunId cache cannot replay an earlier one', async () => {
    const r1 = await dry(c, c.args)
    const state = repo => ({ [`${repo} state`]: () => ({ workstreams: c.args.workstreams.filter(w => path.basename(w.repo) === repo).map(w => ({ id: w.id, head: r1.heads[w.id], merged: true })) }) })
    const resume = (from, extra = {}) => dry(c, { ...c.args, resume: 'run-1', carryForward: from.r.carryForward, ...extra }, { own: { ...state('alpha'), ...state('beta') } })
    const [ask] = r1.r.humanCheck, answer = { humanChecks: { [ask.id]: { sha: ask.sha, answer: 'ok' } } }
    const r2 = await resume(r1), r2b = await resume(r1, answer), r3 = await resume(r2, answer), r4 = await resume(r3, answer)
    for (const repo of ['alpha', 'beta']) {
      const probe = run => run.prompts[`${repo} state`]
      assert.equal(probe(r1), undefined, `call 1 probes ${repo}`)
      const sent = [r2, r2b, r3, r4].map(probe)
      assert.ok(sent.every(Boolean), `a resume sent no ${repo} state probe`)
      assert.equal(new Set(sent).size, sent.length, `two resumes sent the same ${repo} state probe`)
    } }]]
}

// ---- dry run: the real script against a mock agent that always succeeds (the checks' mock), so a rejected arg fails here ----
const SHA = n => String(n).padStart(40, 'a')
const PUSH = { status: 'done', ok: true, tests: 't', gateTail: 'gate exit=0', sharedEdits: [], decisions: [], questions: [], notes: [] }
const GREEN = { green: true, summary: '12 passed', command: 'mock gate', flaky: [] }
async function dry(c, args, { file = 'workflow.js', own = {} } = {}) {
  process.argv[2] = path.join(c.runDir, file) // run.mjs loads the script named there, as for the checks
  const { Run } = await import(`${pathToFileURL(path.join(c.skill, 'tests/run.mjs'))}?${file}`)
  const prompts = {}, calledWith = {}, labels = [], heads = {}, tips = {}, unknown = []
  let n = 1000
  const next = () => SHA(++n)
  const agent = async (prompt, o) => {
    const label = o.label.replace(/ attempt \d+$/, ''), id = label.split(' ')[0], w = args.workstreams.find(x => x.id === id)
    const tip = tips[w ? path.basename(w.repo) : id] ||= next()
    prompts[label] = prompt; calledWith[label] = o; labels.push(label)
    const mine = own[label]?.(prompt)
    const verdict = { verdict: 'pass', sections: 's', sha: tip, tests: 't', gate: GREEN, findings: [], verified: [], questions: [] }
    const reply = x => ({ ...x, ...mine })
    if (label.startsWith('health ')) return reply({ ok: true, notes: 'git version 2' })
    if (label.endsWith(' state')) return reply({ featureSha: tip, workstreams: [] })
    if (label.endsWith(' implement')) return reply({ ...PUSH, sha: heads[id] = mine?.sha ?? next() })
    if (/ review c\d+$/.test(label)) return reply({ headSha: heads[id], findings: [] })
    const asked = [...new Set([...prompt.matchAll(/"id":"([^"]+)"/g)].map(m => m[1]))] // the finding ids a fix or its validation is about
    if (/ fix c\d+$/.test(label)) return reply({ ...PUSH, sha: heads[id] = mine?.sha ?? next(), answers: asked.map(id => ({ id, action: 'fixed', note: 'n' })) })
    if (/ validate c\d+$/.test(label)) return reply({ headSha: heads[id], gate: GREEN, evidence: 'e', verified: asked, open: [], questions: [] })
    if (label.endsWith(' merge')) return reply({ ...PUSH, sha: tips[path.basename(w.repo)] = next(), preMergeSha: tip, baseAtMerge: tip })
    if (label.endsWith(' review')) return reply({ headSha: tip, findings: [], seams: 'none' })
    if (/ docs( fix)?$/.test(label)) return reply({ baseSha: tip, sha: '', files: [], prBody: false, ok: true, tests: 't', notes: [] })
    if (label.endsWith(' validate')) return reply(verdict)
    if (label.endsWith(' promote')) return reply({ ok: true, sha: prompt.match(/ to ([0-9a-f]{40})/)?.[1], notes: [] })
    if (label === 'drift') return reply({ ok: true, notes: [], sections: 's', drift: [] })
    if (label === 'contracts') return reply({ verdict: 'pass', sections: 's', findings: [] })
    unknown.push(label)
    throw new Error(`no mock for ${label}`)
  }
  const parallel = fs => Promise.all(fs.map(f => f().catch(() => null)))
  let timer
  const hung = new Promise((_, no) => { timer = setTimeout(() => no(new Error('the dry run hung')), 120000) })
  const r = await Promise.race([Run(structuredClone(args), agent, parallel, () => {}, { total: null, spent: () => 0, remaining: () => Infinity }), hung]).finally(() => clearTimeout(timer))
  assert.deepEqual(unknown, [], `the dry run's mock does not know the steps ${unknown.join(', ')}: teach dry() about them`)
  return { r, prompts, calledWith, labels, heads }
}

// ---- main ----
let opt
try { opt = parseArgs({ allowPositionals: true, options: { version: { type: 'string' }, 'skill-dir': { type: 'string' }, 'run-dir': { type: 'string' }, 'skip-checks': { type: 'boolean' } } }) } catch (e) { usage(e.message) }
const [scenario, destArg, ...rest] = opt.positionals, sc = Object.hasOwn(SCENARIOS, scenario ?? '') ? SCENARIOS[scenario] : null
if (scenario === 'S16') { console.error('preflight: S16 has no run of its own: it is scored from S20\'s call 1; preflight S20'); process.exit(2) }
if (!sc) usage(`unknown scenario ${scenario ?? ''}`)
if (!destArg || rest.length) usage('exactly one dest is needed')
if (!/^\d+\.\d+\.\d+$/.test(opt.values.version ?? '')) usage('--version X.Y.Z is needed')

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-')))
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }))
async function check(name, fn) {
  try {
    const more = await fn()
    console.log(`ok   ${name}${more ? `: ${more}` : ''}`)
    return more
  } catch (e) {
    console.log(`FAIL ${name}\n${tail(e.message)}`)
    process.exit(1)
  }
}
const skillArg = path.resolve(opt.values['skill-dir'] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '../skills/run'))
const c = { tmp, skill: skillArg, dest: path.resolve(destArg) }

await check(`plugin under test is ${opt.values.version}`, () => {
  c.skill = fs.realpathSync(skillArg); c.root = path.resolve(c.skill, '../..'); c.fixture = path.join(c.skill, 'tests/fixture')
  const { version } = JSON.parse(fs.readFileSync(path.join(c.root, '.claude-plugin/plugin.json'), 'utf8'))
  assert.equal(version, opt.values.version, `${c.root}/.claude-plugin/plugin.json says ${version}, not ${opt.values.version}`)
})
await check('what the run executes is committed', () => {
  // the skill's scripts and the fixture; docs and check files run in no eval, so an edit there does not block one
  const dirty = must('git', ['-C', c.root, 'status', '--porcelain', '-uall', '--', '.claude-plugin', 'skills/run',
    ...['skills/run/*.md', 'skills/run/references/*.md', 'skills/run/tests/*.md', 'skills/run/tests/*.mjs'].map(g => `:(exclude,glob)${g}`)])
  assert.equal(dirty, '', `uncommitted:\n${dirty}`)
  c.sha = must('git', ['-C', c.root, 'rev-parse', 'HEAD'])
  return `${must('git', ['-C', c.root, 'rev-parse', '--abbrev-ref', 'HEAD'])} ${c.sha.slice(0, 7)}`
})
await check('run dir is free', () => {
  if (opt.values['run-dir']) fs.mkdirSync(c.runDir = path.resolve(opt.values['run-dir']), { recursive: true })
  else { const root = path.resolve(process.env.HYDRA_EVAL_ROOT || os.tmpdir()); fs.mkdirSync(root, { recursive: true }); c.runDir = fs.mkdtempSync(path.join(root, 'run-')) }
  for (const f of ['workflow.js', 'args.json', ...Object.keys(sc.files || {})]) assert.ok(!fs.existsSync(path.join(c.runDir, f)), `${c.runDir} already holds ${f}: one run dir per run`)
  return c.runDir
})
await check(`fixture --${sc.mode}`, () => {
  c.args = JSON.parse(must('bash', [path.join(c.fixture, 'build.sh'), destArg, `--${sc.mode}`]))
  return (c.dest = fs.realpathSync(destArg))
})

if (opt.values['skip-checks']) console.log('skip build.test.sh, check*.mjs, run-cmd.test.mjs (--skip-checks)')
else {
  // on a clone of HEAD: build.test.sh fails when anyone edits the checkout while it runs
  const at = path.join(tmp, 'head'), tests = path.join(at, 'skills/run/tests')
  await check('clone of HEAD for the checks', () => { must('git', ['clone', '-q', '--shared', '--no-checkout', c.root, at]); must('git', ['-C', at, 'checkout', '-q', c.sha]) })
  // some checks time things, and a loaded machine fails one that a second try passes
  const test = (name, cmd, args, opts) => check(name, () => {
    try { must(cmd, args, opts) } catch (e) { must(cmd, args, opts); return `passed on a retry, first:\n${tail(e.message)}` }
  })
  await test('skills/run/tests/fixture/build.test.sh', 'bash', [path.join(tests, 'fixture/build.test.sh')])
  for (const f of fs.readdirSync(tests).filter(f => /^check\d*\.mjs$/.test(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })))
    await test(`skills/run/tests/${f}`, process.execPath, [f, '../workflow.js'], { cwd: tests })
  await test('skills/run/tests/run-cmd.test.mjs', process.execPath, ['run-cmd.test.mjs'], { cwd: tests })
}

await check('call-1 workflow.js and args.json', () => {
  for (const f of sc.args || []) f(c.args)
  if ('skillDir' in c.args) c.args.skillDir = c.skill
  const src = path.join(c.skill, 'workflow.js')
  fs.copyFileSync(src, path.join(c.runDir, 'workflow.js'))
  for (const [f, make] of Object.entries(sc.files || {})) fs.writeFileSync(path.join(c.runDir, f), make(fs.readFileSync(src, 'utf8'), c))
  fs.writeFileSync(path.join(c.runDir, 'args.json'), `${JSON.stringify(c.args, null, 2)}\n`)
})
await check('the workflow accepts the args, and a dry run on a mock agent merges every workstream', async () => {
  const { r, labels } = await dry(c, c.args)
  assert.deepEqual(r.workstreams.filter(w => !w.merged).map(w => [w.id, ...w.escalations]), [], 'workstreams that did not merge')
  if (c.args.docsRepos.length === 0) same(labels.filter(l => l.endsWith(' docs')), [], 'docs agents with docsRepos []')
})
for (const planted of sc.planted) for (const [name, fn] of planted(c)) await check(name, fn)

console.log(`run dir ${c.runDir}`)
if (sc.run) console.log(`run ${path.join(c.runDir, sc.run)}, never ${path.join(c.runDir, 'workflow.js')}`)
console.log(`args ${JSON.stringify(c.args)}`)
console.log(`preflight ok ${scenario} ${c.dest}`)
