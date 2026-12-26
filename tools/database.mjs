import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { catalog, configKey, runKey } from '../dist/core/catalog.js'
import { parseShare } from '../dist/core/share.js'
const id = (s) => createHash('sha256').update(s).digest('hex').slice(0, 24)
export const read = (path) => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
const json = (x) => JSON.stringify(x, null, 2) + '\n'

const files = (dir) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((n) => n.endsWith('.json'))
        .sort()
    : []
const directory = (s) => join(s.id, id(configKey(s)))
const config = ({ id, revision, mode, draft, options }) => ({ id, revision, mode, draft, options })
const row = (r) => join(directory(parseShare(r.code)), id(runKey(r)) + '.json')

export function load(root = 'database') {
  const records = []
  if (existsSync(root))
    for (const model of readdirSync(root).sort()) {
      if (model.endsWith('.md')) continue
      for (const key of readdirSync(join(root, model)).sort()) {
        const dir = join(root, model, key)
        const paths = files(dir).filter((n) => n !== 'config.json')
        if (!paths.length) throw Error('Empty configuration ' + dir)
        for (const path of paths) {
          const src = join(dir, path)
          const data = read(src)
          const [r] = catalog([data]).runs
          if (
            r.origin === 'local' ||
            join(root, row(r)) !== src ||
            json(data) !== json(r) ||
            json(read(join(dir, 'config.json'))) !== json(config(parseShare(r.code)))
          )
            throw Error('Noncanonical or inconsistent record ' + src)
          records.push(r)
        }
      }
    }

  const data = catalog(records)
  if (data.runs.length !== records.length) throw Error('Duplicate runs')
  return data.runs
}
export function store(r, root = 'database') {
  r = catalog([r]).runs[0]
  const file = join(root, row(r))
  mkdirSync(dirname(file), { recursive: true })
  const meta = join(dirname(file), 'config.json')
  if (!existsSync(meta)) writeFileSync(meta, json(config(parseShare(r.code))), { flag: 'wx' })
  writeFileSync(file, json(r), { flag: 'wx' })
}
