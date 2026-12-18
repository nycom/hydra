// Proves a planner's emitted args run in workflow.js, and reads a plan dir's hashes, seal and review state.
// node check-args.mjs <launch.json> | <plan dir> [--structural] | --hot   (exit 0 pass, 1 fail, 2 usage or unreadable input; WARN lines never fail)
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const WF = fileURLToPath(new URL('workflow.js', import.meta.url))
const [target, flag, ...rest] = process.argv.slice(2)
const sha = b => createHash('sha256').update(b).digest('hex')
const json = f => JSON.parse(readFileSync(f, 'utf8'))
const bytes = f => existsSync(f) ? readFileSync(f) : null

// the default shared-file list, read from workflow.js's `const HOT = [...]` literal
const HOT = (() => { try { return JSON.parse(readFileSync(WF, 'utf8').match(/^const HOT = (\[.*\])$/m)[1].replace(/'/g, '"')) } catch { return null } })()
// `**/` also matches at the root, a trailing `/**` matches the dir itself and all below it, `*` never crosses `/`
const globRe = g => new RegExp(`^${g.split(/(\*\*\/|\/\*\*$|\*)/).map(p => ({ '**/': '(?:.*/)?', '/**': '(?:/.*)?', '*': '[^/]*' })[p] ?? p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('')}$`)
// as the merge backstop's git pathspec: a trailing `/` means `/**`, and a hot entry without `*` also covers all below it
const hotGlob = g => g.endsWith('/') || !g.includes('*') ? g.replace(/\/?$/, '/**') : g
// a literal entry fails on any hot glob it matches; a dir entry only when it equals or lies inside a hot dir
const hotHit = (f, hot) => { const dir = /\/(\*\*)?$/.test(f), p = f.replace(/\/(\*\*)?$/, ''); return hot.find(h => { const g = hotGlob(h); return (!dir || g.endsWith('/**')) && globRe(g).test(p) }) }
const key = r => String(r).replace(/^~\//, `${homedir()}/`).replace(/\/+$/, '')

const extraRules = a => {
  const fails = []
  // except cycles: null (converge) and carryForward, a result passed back whole (passed: null = the stage never passed)
  const walk = (v, at) => v === null ? fails.push(`null at ${at || 'the top'}: leave the key out`)
    : typeof v === 'object' && Object.entries(v).forEach(([k, x]) => !at && ['cycles', 'carryForward'].includes(k) || walk(x, Array.isArray(v) ? `${at}[${k}]` : at ? `${at}.${k}` : k))
  walk(a, '')
  const W = Array.isArray(a?.workstreams) ? a.workstreams : [], R = Array.isArray(a?.repos) ? a.repos : []
  const spellings = {}
  for (const r of [...W, ...R, ...(Array.isArray(a?.docsRepos) ? a.docsRepos : [])]) if (typeof r?.repo === 'string') (spellings[key(r.repo)] ||= new Set()).add(r.repo)
  for (const s of Object.values(spellings)) if (s.size > 1) fails.push(`one repo spelled ${s.size} ways: ${[...s].map(x => JSON.stringify(x)).join(', ')}; use one string everywhere`)
  if (!HOT) fails.push('no const HOT = [...] literal found in workflow.js')
  for (const w of W) {
    const own = R.find(c => key(c?.repo) === key(w?.repo))?.hot, hot = Array.isArray(own) ? own : HOT || []
    for (const f of Array.isArray(w?.files) ? w.files : []) { const g = typeof f === 'string' && hotHit(f, hot); if (g) fails.push(`workstream ${w.id}: files entry ${f} is a hot path (${g}); return shared-file changes as sharedEdits`) }
  }
  const missing = W.filter(w => w?.files == null)
  if (missing.length && missing.length < W.length) fails.push(`files set on some workstreams only: add files to ${missing.map(w => w?.id).join(', ')}`)
  return fails
}

// what the args cannot prove, printed and never failed: the WARN lines workflow.js logs before its launch line, then these
const logged = []
const warnings = a => [...logged, ...(a?.fixupFrom != null ? ['WARN fixupFrom: code fix-ups re-run full until a full wholeBranch re-run passes (integrated review included); then name the last passed full pass: its finalSha after docs-only fix-ups, else its reviewedSha; later scoped re-runs keep it, a fix-up of a fix-up included, never a scoped pass\'s own sha'] : [])]

const STOP = new Error('reached the first log call that is not a WARN line')
const stop = () => { throw STOP }
const say = m => { if (!String(m).startsWith('WARN ')) stop(); logged.push(String(m)) }
const checkArgs = async a => {
  process.argv[2] = WF // the loader reads the workflow path from here at import
  const { Run } = await import('./tests/run.mjs')
  const args = structuredClone(a) // workflow.js normalises repo, base, reviewModel and brief in place
  if (args && typeof args === 'object' && args.skillDir === undefined) args.skillDir = '/stub/skill-dir'
  const fails = []
  // workflow.js throws on bad args before its first log call that is not a WARN line, and calls no agent or parallel before it
  try { await Run(args, stop, stop, say, { spent: () => 0, remaining: () => Infinity }) } catch (e) { if (e !== STOP) fails.push(String(e?.message ?? e)) }
  return [...fails, ...extraRules(a)]
}

const CARD = ['cycles', 'maxCycles', 'tokenBudget', 'tokenReserve', 'localOnly']
const canon = v => Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v)
// "\n"-terminated lines, plus a non-empty unterminated last one
const decisionLines = dir => { const l = (bytes(join(dir, 'decisions.md')) ?? '').toString().split('\n'); if (l.at(-1) === '') l.pop(); return l }
const hashes = dir => {
  const a = json(join(dir, 'hydra-args.json'))
  for (const k of CARD) delete a[k]
  for (const w of a.workstreams || []) delete w.humanCheck
  const cases = bytes(join(dir, 'cases.md')), lines = decisionLines(dir)
  return { structuralSha: sha(canon(a)), casesSha: cases ? sha(cases) : '', decisionsLines: lines.length, decisionsPrefixSha: sha(lines.join('\n')) }
}
const seal = dir => {
  if (!existsSync(join(dir, 'seal.json'))) return 'none'
  const files = json(join(dir, 'seal.json')).files || {}
  const stale = 'launch.json' in files ? Object.entries(files).find(([f, h]) => { const b = bytes(join(dir, f)); return !b || sha(b) !== h })?.[0] : 'launch.json'
  return stale ? `stale (${stale})` : 'fresh'
}
const review = dir => {
  if (!existsSync(join(dir, 'review.json'))) return 'run (no review.json)'
  const r = json(join(dir, 'review.json')), h = hashes(dir), lines = decisionLines(dir)
  const why = r.model !== 'fable' ? `reviewed on ${r.model}, not fable`
    : !['reviewer', 'hydra:reviewer'].includes(r.agent) ? `reviewer agent ${r.agent}`
    : r.structuralSha === undefined ? 'review.json has no hashes'
    : r.structuralSha !== h.structuralSha ? 'structural change'
    : r.casesSha !== h.casesSha ? 'cases.md changed'
    : sha(lines.slice(0, r.decisionsLines).join('\n')) !== r.decisionsPrefixSha ? 'an earlier decisions.md line changed' : ''
  return why ? `run (${why})` : 'skip'
}

const main = async () => {
  if (target === '--hot' && !flag) return HOT ? [0, JSON.stringify(HOT)] : [1, '', 'no const HOT = [...] literal found in workflow.js']
  if (!target || rest.length || (flag && flag !== '--structural')) return [2, '', 'usage: node check-args.mjs <launch.json> | <plan dir> [--structural] | --hot']
  const dir = statSync(target).isDirectory()
  if (flag) return dir ? [0, JSON.stringify(hashes(target))] : [2, '', `--structural needs a plan dir: ${target}`]
  const a = json(dir ? join(target, 'launch.json') : target)
  const fails = await checkArgs(a), warn = warnings(a).map(w => `\n${w}`).join('')
  const args = fails.length ? `FAIL ${fails.join('; ').replace(/\n/g, ' ')}` : 'PASS'
  return [fails.length ? 1 : 0, (dir ? `args: ${args}\nseal: ${seal(target)}\nplan review: ${review(target)}` : fails.length ? fails.join('\n') : 'PASS') + warn]
}
const [code, out, err] = await main().catch(e => [2, '', `check-args: ${String(e?.message ?? e).split('\n')[0]}`])
if (out) console.log(out)
if (err) console.error(err)
process.exitCode = code
