import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  aggregate,
  catalog,
  configKey,
  fromReport,
  match,
  readCatalog,
  search,
} from '../dist/core/catalog.js'
import { draftLabel, models, parseShare, precisionLabel, shareCode } from '../dist/core/share.js'
const read = (name) => JSON.parse(readFileSync(name, 'utf8'))
const base = read('fixtures/capture-v1.json')
const built = readCatalog(read('.local/catalog/index.json'), false)
const [gpu] = fromReport(base).gpus
const q4 = read('fixtures/shares-v2.json')[0]
function generate(ms = 1000, draft = 3) {
  const r = fromReport(base)
  const engine = structuredClone(q4.engine)
  engine.plan.draft_tokens = draft
  r.code = shareCode(q4.model, engine)
  r.engineBuild = 'aabbccdd'
  r.runtime = '0.2.0'
  for (const t of r.timings.slice(1)) t[4] = t[3] + ms * 1000
  return r
}
test('preserve model versions in searches and distinguish fixed and dynamic drafts', () => {
  const [e] = aggregate(catalog([generate()]))
  const old = { ...e, detail: 'GPU 15361 MiB' }
  assert.equal(search([old], { text: '1.5' }).length, 0)
  assert.equal(search([{ ...old, name: 'Muse 1.5' }], { text: '1.5' }).length, 1)
  const label = (opts) => draftLabel({ ...e.s, draft: 3, options: { engine: 'fastq4', draft_tokens: 3, speculative: 'mtp', ...opts } })
  assert.equal(label({}), 'MTP 动态 ≤ 3')
  assert.equal(label({ threshold: '0' }), 'MTP 固定 × 3')
  assert.equal(label({ threshold: '0.2' }), 'MTP 阈值 0.2 ≤ 3')
  assert.equal(label({ engine: 'fastmuse', speculative: 'dflash2' }), 'DFlash2 固定 × 3')
  const precision = (id, precision) => precisionLabel({ ...e.s, id, options: { precision } })
  assert.equal(precision('fastq4', 'w4a4'), 'NVFP4 · W4A4')
  assert.equal(precision('fastq4', 'w4a8'), 'NVFP4 · W4A8')
  assert.equal(precision('fastq4-fp8', 'fp8'), 'FP8')
  assert.equal(precision('fastq4', undefined), 'NVFP4')
})
test('search the distributed index without accepting a synthetic or stale row', () => {
  const entries = aggregate(built)
  assert.ok(entries.length > 0)
  for (const e of entries) {
    assert.equal(parseShare(e.s.code).id, e.s.id)
    assert.ok(e.gpus.every((g) => g.name !== 'Test GPU'))
    assert.ok(e.samples.every((v) => v.decode > 0 && v.ttft > 0))
    assert.equal(e.quant, models[e.s.id][1])
    assert.equal(search([e], { text: e.gpus[0].name, model: e.s.id, exact: true }, e.gpus).length, 1)
  }
  assert.equal(search(entries, { text: 'no-such-gpu' }).length, 0)
  assert.throws(() => readCatalog({ ...built, workload: 'spoofed' }))
  assert.throws(() => readCatalog({ ...base, simulated: true }))
  assert.throws(() => readCatalog({ ...built, runs: [{ ...built.runs[0], simulated_sm: 86 }] }))
  assert.throws(() => readCatalog({ ...base, engine: { ...base.engine, id: 'fastnano' } }))
})

test('classify by actual devices, not free memory or an identical SM', () => {
  const card = { name: 'NVIDIA GeForce RTX 3090', sm: 86, mib: 24576 }
  assert.equal(match([card], [{ ...card, name: 'RTX 3090', mib: 24560 }]), 'exact')
  for (const delta of [{ name: 'RTX 3090 Ti' }, { name: 'RTX 3090 Laptop GPU' }, { mib: 12288 }])
    assert.equal(match([card], [{ ...card, ...delta }]), 'similar')
  assert.equal(match([card], [card, card]), 'similar')
  assert.equal(match([card], [gpu]), 'other')
  assert.equal(match([gpu], []), 'unknown')
  assert.equal(match([gpu, card], [card, gpu]), 'exact')
})

test('a config groups distinct runs, ignoring duplicates, estimates and submitted scores', () => {
  const a = generate(),
    b = generate(500)
  const other = structuredClone(q4.engine)
  other.plan.estimate_mib.peak += 10
  const code = shareCode(q4.model, other)
  assert.equal(configKey(parseShare(code)), configKey(parseShare(a.code)))
  const entries = aggregate(catalog([a, b, { ...a, code, date: '2026-03-02', decode: 999999 }]))
  assert.equal(entries.length, 1)
  assert.equal(entries[0].samples.length, 2)
  assert.equal(entries[0].decode, 150)
  assert.equal(entries[0].low, 100)
  assert.equal(entries[0].high, 200)
  const local = readCatalog(catalog([a, b]))
  assert.equal(local.runs[0].origin, 'local')
  assert.equal(aggregate(local)[0].comparable, false)
  assert.equal(catalog([fromReport(base), fromReport(read('fixtures/report-v1.json'))]).runs.length, 1)
})

test('only compare aligned workloads on identical hardware and known builds', () => {
  const a = generate(),
    b = generate(500, 2)
  for (const t of b.timings.slice(1)) {
    t[3] += 10000
    t[4] += 10000
  }
  const entries = aggregate(catalog([a, b]))
  const result = search(entries, {}, [gpu])
  assert.equal(result[0].decode, 200)
  assert.equal(result[0].fastest, true)
  assert.equal(result[1].quickest, true)
  assert.equal(search(entries, { sort: 'ttft' })[0].decode, 100)
  assert.equal(search(entries, { mode: 'hybrid' }).length, 0)
  assert.equal(search(entries, { speculative: 'mtp', context: 8192 }).length, 2)
  assert.equal(search(entries, { context: 16384 }).length, 0)
  assert.equal(search(entries, { exact: true }, [{ ...gpu, mib: 12000 }]).length, 0)
  assert.ok(search(entries, {}, [{ ...gpu, mib: 12000 }]).every((v) => !v.fastest && !v.quickest))
  for (const delta of [
    { engineBuild: null },
    { engineBuild: 'abcdefab' },
    { runtime: '0.1.1' },
    { gpus: [{ ...gpu, mib: 12000 }] },
    { timings: b.timings.map((t) => [t[0], 0, ...t.slice(2)]) },
  ]) {
    assert.ok(search(aggregate(catalog([a, { ...b, ...delta }]))).every((v) => !v.fastest && !v.quickest))
  }
})

test('reject corrupted codes, malformed hardware and inconsistent measurements', () => {
  const r = generate()
  for (const patch of [
    { code: r.code + 'a' },
    { gpus: [] },
    { gpus: [gpu, gpu] },
    { gpus: [{ ...gpu, name: '/private/device' }] },
    { date: '2026-02-31' },
    { timings: [[1, 2, 3, 4, 5]] },
    { timings: r.timings.map((t) => [t[0], t[1], 1, t[3], t[4]]) },
  ])
    assert.throws(() => catalog([{ ...r, ...patch }]))
  assert.equal(
    readCatalog({ ...built, runs: [{ ...r, origin: 'acceptance', command: 'secret' }] }).runs[0].command,
    undefined,
  )
  assert.ok(!JSON.stringify(built).match(/command|path|tokenizer|localhost|api.key|password|secret/i))
})
