import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { domain, feedLimit, validatePublished, verifySnapshot } from '../dist/core/community.js'
import { catalog } from '../dist/core/catalog.js'
import { load } from './database.mjs'

export function pin(key) {
  const pub = createPublicKey(key)
  if (pub.asymmetricKeyType !== 'ed25519') throw Error('Expected Ed25519 key')
  return Buffer.from(pub.export({ format: 'jwk' }).x, 'base64url').toString('hex')
}
export function keygen(path) {
  const { privateKey } = generateKeyPairSync('ed25519')
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' })
  writeFileSync(path, pem, { flag: 'wx', mode: 0o600 })
  return pin(privateKey)
}
export async function publish(path, serial, keyFile, root = 'database', expected) {
  const key = createPrivateKey(readFileSync(keyFile))
  const trusted = pin(key)
  if (expected && trusted !== expected) throw Error('Signing key does not match the client public key')
  if (existsSync(path)) {
    const current = await verifySnapshot(readFileSync(path, 'utf8'), trusted)
    if (serial <= current.serial) throw Error('Increment the release serial')
  }
  const data = validatePublished(catalog(load(root)))
  const body = JSON.stringify({ schema: domain, serial, published: new Date().toISOString(), data })
  const raw = JSON.stringify({ body, signature: sign(null, Buffer.from(body), key).toString('hex') })
  if (Buffer.byteLength(raw) > feedLimit) throw Error('Feed too large')
  await verifySnapshot(raw, trusted)
  const temp = path + '.' + process.pid + '.tmp'
  writeFileSync(temp, raw, { flag: 'wx' })
  renameSync(temp, path)
  return { serial, runs: data.runs.length, publicKey: trusted }
}
