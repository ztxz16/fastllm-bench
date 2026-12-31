import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { queue, service } from '../tools/service.mjs'
import { load, read } from '../tools/database.mjs'
import { keygen, publish } from '../tools/publish.mjs'
import { aggregate, catalog } from '../dist/core/catalog.js'
import { advance, compare, reviewSubmission, submission, verifySnapshot } from '../dist/core/community.js'

const report = read('fixtures/report-v1.json')
const data = submission({ ...report, command: 'private', path: 'secret', median: { decode: 123456 } })
test('project submissions and recalculate comparisons from counters', () => {
  assert.doesNotMatch(JSON.stringify(data), /private|secret|command|median|123456/)
  assert.throws(() => reviewSubmission({ ...data, author: 'secret' }))
  assert.throws(() => reviewSubmission({ ...data, run: { ...data.run, origin: 'acceptance' } }))
  const [e] = aggregate(catalog([reviewSubmission(data)]))
  const baseline = compare(e, report)
  assert.ok(baseline.metrics.every((m) => m.delta === null || m.delta === 0))
  const faster = structuredClone(report)
  for (const t of faster.rounds) t.last_us = t.first_us + (t.last_us - t.first_us) / 2
  faster.gpus[0].name = 'Other GPU'
  const result = compare(e, faster)
  assert.equal(result.metrics[0].delta, 100)
  assert.match(result.notes.join(' '), /显卡/)
})

test('FLH3 compares engine revisions independently of missing runtime metadata', () => {
  const capture = read('fixtures/capture-v1.json')
  capture.engine.build = {
    engine: { version: '0.1.0', source: 'a'.repeat(40) },
    draft_revision: 'b'.repeat(40),
    model_revision: 'c'.repeat(40),
  }
  const [entry] = aggregate(catalog([reviewSubmission(submission(capture))]))
  const result = compare(entry, capture)
  assert.ok(result.notes.includes('Runtime 版本未核对'))
  assert.ok(!result.notes.some((v) => v.includes('引擎')))
  capture.engine.build.engine.source = 'd'.repeat(40)
  assert.ok(compare(entry, capture).notes.includes('引擎构建不同'))
})

test('only approved records can enter a signed release, rollback and tampering rejected', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bench-test-'))
  const db = queue(join(dir, 'db.sqlite')),
    root = join(dir, 'database'),
    feed = join(dir, 'catalog.json')
  const server = service(db, feed)
  t.after(() => {
    server.close()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/bench/api/v1/'
  const post = async (value) =>
    fetch(url + 'submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
    })
  assert.equal((await fetch(url + 'catalog')).status, 503)
  assert.equal((await fetch(url + 'review')).status, 404)
  assert.equal((await post({ ...data, extra: 1 })).status, 400)
  assert.equal((await post({ padding: '0'.repeat(9000) })).status, 413)
  const receipt = await (await post(data)).json()
  assert.equal(receipt.status, 'pending')
  assert.deepEqual(await (await post(data)).json(), receipt)
  const other = structuredClone(data)
  other.run.timings[2][4]++
  const reject = db.submit(other)
  db.decide(reject.id, 'rejected', 'Duplicate sample', root)
  assert.throws(() => db.decide(reject.id, 'approved', 'invalid', root))
  assert.equal(db.list().length, 1)
  assert.equal(load(root).length, 0)
  db.decide(receipt.id, 'approved', 'Source verified', root)
  assert.equal(load(root).length, 1)
  assert.equal(db.list().length, 0)
  const key = join(dir, 'test.key'),
    pub = keygen(key)
  await publish(feed, 1, key, root, pub)
  const raw = await (await fetch(url + 'catalog')).text()
  const first = await verifySnapshot(raw, pub)
  assert.equal(first.data.runs.length, 1)
  assert.equal(first.data.runs[0].origin, 'community')
  await assert.rejects(verifySnapshot(raw.replace('community', 'acceptance'), pub))
  await assert.rejects(verifySnapshot(raw, keygen(join(dir, 'other.key'))))
  await assert.rejects(publish(feed, 1, key, root))
  await publish(feed, 2, key, root)
  const next = await verifySnapshot(readFileSync(feed, 'utf8'), pub)
  assert.equal(advance(first, first), first)
  assert.equal(advance(first, next), next)
  assert.throws(() => advance(next, first))
  assert.throws(() => advance(next, { ...next, published: first.published + 'x' }))
})
