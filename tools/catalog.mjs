import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { aggregate, catalog, configKey, fromReport, runKey, search } from '../dist/core/catalog.js'
import { parseShare } from '../dist/core/share.js'

const id = (s) => createHash('sha256').update(s).digest('hex').slice(0, 24)
const read = (path) => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
const json = (x) => JSON.stringify(x, null, 2) + '\n'
const root = 'database'
const files = (dir) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((n) => n.endsWith('.json'))
        .sort()
    : []
const directory = (s) => join(root, s.id, id(configKey(s)))
const config = ({ id, revision, mode, draft, options }) => ({ id, revision, mode, draft, options })
const row = (r) => join(directory(parseShare(r.code)), id(runKey(r)) + '.json')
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
          row(r) !== src ||
          json(data) !== json(r) ||
          json(read(join(dir, 'config.json'))) !== json(config(parseShare(r.code)))
        )
          throw Error('Noncanonical or inconsistent record ' + src)
        records.push(r)
      }
    }
  }

const [cmd = 'build', ...args] = process.argv.slice(2)
if (cmd === 'add') {
  const field = (flag) => args.find((a) => a.startsWith(flag + '='))?.slice(flag.length + 1)
  const inputs = args.filter((a) => !a.startsWith('--'))
  if (!inputs.length) throw Error('Supply one or more JSON captures or reports')
  const added = inputs.map((path) => {
    const data = read(path)
    const r = fromReport(data)
    r.engineBuild = field('--engine') ?? null
    r.runtime = field('--runtime') ?? null
    if (
      !/^([a-f0-9]{7,64}|v?\d+\.\d+\.\d+(?:[-+][\w.-]+)?)$/.test(r.engineBuild ?? '0.0.0') ||
      !/^v?\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(r.runtime ?? '0.0.0')
    )
      throw Error('Invalid version')
    return r
  })
  const all = catalog([...records, ...added])
  for (const r of all.runs.slice(records.length)) {
    const file = row(r)
    mkdirSync(dirname(file), { recursive: true })
    const meta = join(dirname(file), 'config.json')
    if (!existsSync(meta)) writeFileSync(meta, json(config(parseShare(r.code))), { flag: 'wx' })
    writeFileSync(file, json(r), { flag: 'wx' })
  }
  console.log('Added', all.runs.length - records.length, 'of', inputs.length, 'runs')
  records.splice(0, records.length, ...all.runs)
} else if (!['build', 'find'].includes(cmd)) throw Error('Expected add, build or find')
const data = catalog(records)
if (data.runs.length !== records.length) throw Error('Duplicate runs')
const entries = aggregate(data)
if (cmd === 'find') {
  const rows = search(entries, { text: args.join(' ') })
  for (const e of rows)
    console.log(
      e.gpu,
      e.name,
      e.quant,
      e.s.mode,
      e.s.options.context,
      e.s.options.speculative,
      e.decode.toFixed(1) + ' tok/s',
      e.ttft.toFixed(2) + ' ms',
      'n=' + e.samples.length,
      '\n' + e.s.code,
    )
  if (!rows.length) console.log('没有匹配配置')
} else {
  mkdirSync('.local/catalog', { recursive: true })
  writeFileSync('.local/catalog/index.json', JSON.stringify(data) + '\n')
  console.log(entries.length, 'groups,', data.runs.length, 'measurements')
}
