import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { reviewSubmission, submissionLimit } from '../dist/core/community.js'
import { runKey } from '../dist/core/catalog.js'
import { load, store } from './database.mjs'

export function queue(path) {
  const db = new DatabaseSync(path)
  db.exec(`PRAGMA busy_timeout=3000;
  CREATE TABLE IF NOT EXISTS submissions(
    id TEXT PRIMARY KEY, received TEXT NOT NULL, body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', decided TEXT, reason TEXT
  ) STRICT;`)
  const find = db.prepare('SELECT * FROM submissions WHERE id=?')
  function get(id) {
    const item = find.get(id)
    if (!item) throw Error('Unknown submission')
    return item
  }
  function submit(value) {
    const run = reviewSubmission(value)
    const id = createHash('sha256').update(runKey(run)).digest('hex').slice(0, 24)
    if (!find.get(id)) {
      const result = db
        .prepare(
          `INSERT OR IGNORE INTO submissions(id,received,body)
        SELECT ?,?,? WHERE (SELECT count(*) FROM submissions WHERE status='pending')<2000
        AND (SELECT count(*) FROM submissions WHERE received>=?)<300`,
        )
        .run(
          id,
          new Date().toISOString(),
          JSON.stringify(value),
          new Date(Date.now() - 3600000).toISOString(),
        )
      if (!result.changes && !find.get(id)) throw Error('busy')
    }
    const item = get(id)
    if (JSON.stringify(reviewSubmission(JSON.parse(item.body))) !== JSON.stringify(run))
      throw Error('Conflicting duplicate')
    return { id, status: item.status }
  }
  function decide(id, status, reason, root = 'database') {
    if (!['approved', 'rejected'].includes(status) || !reason?.trim() || reason.length > 300)
      throw Error('A review decision requires a short reason')
    db.exec('BEGIN IMMEDIATE')
    try {
      const item = get(id)
      if (item.status !== 'pending') throw Error('Already reviewed')
      if (status === 'approved') {
        const run = reviewSubmission(JSON.parse(item.body))
        const existing = load(root).find((r) => runKey(r) === runKey(run))
        if (!existing) store(run, root)
        else if (existing.origin !== 'community' || JSON.stringify(existing) !== JSON.stringify(run))
          throw Error('Already present in database. Reject duplicate instead.')
      }
      db.prepare('UPDATE submissions SET status=?,decided=?,reason=? WHERE id=?').run(
        status,
        new Date().toISOString(),
        reason,
        id,
      )
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  return {
    submit,
    decide,
    get,
    list: () => db.prepare("SELECT * FROM submissions WHERE status='pending' ORDER BY received").all(),
    close: () => db.close(),
  }
}

// Only these two routes are public. Reviews are performed through the local CLI.
export function service(inbox, snapshot) {
  const server = createServer(
    { maxHeaderSize: 8192, requestTimeout: 15000, headersTimeout: 10000 },
    async (req, res) => {
      const headers = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Cache-Control': 'no-store',
        'Content-Type': 'application/json',
        'X-Content-Type-Options': 'nosniff',
      }
      const send = (code, value) => {
        res.writeHead(code, headers)
        res.end(JSON.stringify(value))
      }
      if (req.method === 'GET' && req.url === '/bench/api/v1/catalog') {
        try {
          const content = readFileSync(snapshot)
          res.writeHead(200, headers)
          res.end(content)
        } catch {
          send(503, { error: 'No signed catalog published' })
        }
        return
      }
      if (req.url !== '/bench/api/v1/submissions') return send(404, {})
      if (req.method === 'OPTIONS') return send(204, {})
      if (req.method !== 'POST') return send(405, {})
      if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return send(415, {})
      const size = Number(req.headers['content-length'])
      if (!Number.isSafeInteger(size) || size < 1 || size > submissionLimit) return send(413, {})
      const chunks = []
      try {
        for await (const chunk of req) chunks.push(chunk)
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        send(202, inbox.submit(value))
      } catch (e) {
        send(e.message === 'busy' ? 429 : 400, { error: 'Submission not accepted' })
      }
    },
  )
  server.maxConnections = 64
  return server
}
