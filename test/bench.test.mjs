import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseReport } from '../dist/core/import.js'
import { models, parseShare, shareBase, shareCode } from '../dist/core/share.js'
import { markdown } from '../dist/render/text.js'

const sample = (name) => JSON.parse(readFileSync('fixtures/' + name + '.json', 'utf8'))
const capture = sample('capture-v1')
const report = sample('report-v1')

test('the two v1 formats agree with the original Hub report and hand-calculated rates', () => {
  for (const input of [capture, report]) {
    const r = parseReport(input)
    assert.deepEqual(r, report)
    assert.equal(r.rounds[0].prefill, 81500)
    assert.equal(r.rounds[0].decode, 20)
    assert.deepEqual(r.median, { ttft: 10, decode: 100, hit: 1, prefill: null })
    assert.match(markdown(r, true), /DFlash2 auto ≤ 7/)
    assert.match(markdown(r, false), /DFlash2 动态 ≤ 7/)
    assert.ok(markdown(r, false).includes(shareBase + r.share_code))
  }
})

test('preserve legacy link, five fixed FLH2 codes and dynamic Muse ceiling', () => {
  const legacy = 'FLH1-fastq4.0.1.0.1.0.1.1.0.0.0.35s.1.35s.3.0.0.0.0.mxm.2dc.0.local.1pbip2r'
  const s = parseShare(shareBase + legacy)
  assert.equal(s.options.context, 4096)
  assert.equal(s.options.draft_tokens, 3)
  for (const { code, model, engine } of sample('shares-v2')) {
    assert.equal(shareCode(model, engine), code)
    const v = parseShare(shareBase + code)
    assert.equal(v.id, model.id)
    assert.equal(v.revision, model.revision)
    assert.equal(v.draft, engine.plan.draft_tokens)
    assert.equal(v.options.draft_tokens, engine.options.draft_tokens ?? v.draft)
    assert.equal(parseShare(code + 'x'), null)
    assert.equal(parseShare('https://example.invalid/#' + code), null)
  }
})

test('ignore imported commands, author claims, unknown fields and precomputed scores', () => {
  for (const original of [capture, report]) {
    const x = structuredClone(original)
    x.self_reported = false
    x.median = { decode: 99999 }
    x.command = 'fastllm-hub serve fastq4'
    x.rounds[1].text = 'private'
    x.rounds[1].decode = 99999
    if (x.engine.id) x.engine.command = x.command
    assert.deepEqual(parseReport(x), report)
  }
  const old = parseReport({ ...report, share_code: null })
  assert.equal(old.share_code, null)
  assert.equal(parseReport({ ...capture, gpus: [null] }).gpus[0].mib, null)
})

test('legacy CLI local weights with empty revision never claim a known checkpoint', () => {
  const c = structuredClone(capture)
  Object.assign(c.model, { local: true, managed: false, revision: '', name: 'private' })
  const card = parseReport(c)
  assert.equal(card.revision, null)
  assert.equal(card.weights, 'local')
  assert.equal(parseShare(card.share_code).revision, null)
  assert.equal(card.model, 'Muse Glimmer 30B')
  assert.deepEqual(parseReport(card), card)
  delete c.engine.options.draft_tokens
  assert.equal(parseReport(c).share_code, null)
})

test('reject config contradictions, invalid workload and inconsistent measurements', () => {
  const bad = [
    { ...report, schema: 'unknown' },
    { ...report, streams: 32 },
    { ...report, temperature: 1 },
    { ...report, workload: 'other' },
    { ...report, rounds: report.rounds.slice(1) },
    { ...report, share_code: report.share_code + 'x' },
    { ...report, config: { ...report.config, slots: 32 } },
    { ...report, revision: 'f'.repeat(40) },
    { ...capture, timestamp: -Infinity },
  ]
  for (const v of bad) assert.throws(() => parseReport(v))
  for (const diff of [
    { done: false },
    { tokens: 129 },
    { finish: 'cancelled' },
    { prompt: 817 },
    { first_us: 0 },
    { tokens: 1 },
    { cached: 816 },
    { last_us: 1 },
    { error: 'failed' },
  ]) {
    const c = structuredClone(capture)
    Object.assign(c.rounds[1], diff)
    assert.throws(() => parseReport(c))
  }
  const hot = structuredClone(capture)
  hot.rounds[0].cached = 815
  assert.equal(parseReport(hot).rounds[0].prefill, null)
})

test('offline document is self-contained, blocks network and includes the standalone exercise', () => {
  const html = readFileSync('.local/site/index.html', 'utf8')
  assert.match(html, /connect-src 'none'/)
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|\/\* APP \*\//i)
  assert.match(html, /peak\.check\.mjs/)
  assert.match(html, /qrcode-generator/)
  const embedded = html.match(/data:image\/webp;base64,([A-Za-z0-9+/=]+)/)
  assert.ok(embedded, 'offline speed cards have their artwork')
  assert.deepEqual(Buffer.from(embedded[1], 'base64'), readFileSync('render/accelerator.webp'))
  assert.match(html, /jsQR/)
  assert.match(html, /Apache License/)
  assert.match(html, /id="open-hub"/)
  assert.match(html, /id="setup-art"/)
  assert.doesNotMatch(html, /\/\* SETUP \*\//)
  assert.match(html, /id="scan-image"/)
  assert.doesNotMatch(html, /\/\* JSQR LICENSE \*\//)
})

test('FLH3 matches every registered precision and preserves versions without paths', () => {
  const c = structuredClone(capture)
  const engine = { version: '0.1.2', source: 'ac'.repeat(20) }
  c.engine.build = {
    engine,
    draft_revision: 'b'.repeat(40),
    model_revision: 'c'.repeat(40),
    path: '/private',
  }
  c.engine.options.vision = 'off'
  for (const [id, [name, quant, kind]] of Object.entries(models)) {
    Object.assign(c.model, { id, name, engine: kind, quant })
    c.engine.concurrency = 1
    const ggufMuse = kind === 'fastmuse' && quant.startsWith('GGUF')
    const speculative = {
      fasthy4flash: 'dfly',
      fastq4: 'mtp',
      fastnano: 'mtp',
      fastmuse: 'dflash2',
      fastdsv41: 'dspark',
    }[kind]
    Object.assign(c.engine.plan, {
      precision: ggufMuse ? 'a8' : 'auto',
      speculative,
      draft_tokens: speculative === 'mtp' ? 3 : 7,
    })
    const r = parseReport(c)
    const code = r.share_code
    assert.match(code, /^FLH3-/)
    assert.ok(!code.includes('private'))
    const s = parseShare(shareBase + code)
    assert.equal(s.id, id)
    assert.equal(s.options.engine, kind)
    assert.equal(s.options.precision ?? 'auto', c.engine.plan.precision)
    assert.equal(s.options.vision, 'off')
    assert.deepEqual(s.engineBuild, engine)
    assert.equal(s.revision, c.engine.build.model_revision)
    assert.equal(
      s.draftRevision,
      ['dflash2', 'dspark'].includes(speculative) ? c.engine.build.draft_revision : null,
    )
    assert.equal(parseReport(r).share_code, code)
    assert.equal(parseShare(code.replace('0.1.2', '0.1.3')), null)
    assert.equal(parseShare(code.slice(0, -1)), null)
    assert.equal(parseShare(code.slice(0, 60) + '\n' + code.slice(60)).code, code)
    assert.equal(shareCode({ ...c.model, quant: 'unknown' }, c.engine), null)
  }
})

test('reject ambiguous quantization and conflicting vision or DFly parameters', () => {
  const c = structuredClone(capture)
  assert.equal(shareCode({ ...c.model, quant: 'Safetensors', local: true }, c.engine), null)
  c.engine.options.vision = 'on'
  assert.equal(shareCode(c.model, c.engine), null)
  c.engine.options.vision = 'off'
  c.engine.plan.speculative = 'dfly'
  assert.equal(shareCode(c.model, c.engine), null)
  const model = { id: 'fasthy4flash', engine: 'fasthy4flash', quant: 'INT4' }
  assert.equal(shareCode(model, c.engine), null)
  c.engine.concurrency = 1
  assert.ok(shareCode(model, c.engine))
})
