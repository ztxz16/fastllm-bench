import { mkdirSync, writeFileSync } from 'node:fs'
import { aggregate, catalog, fromReport, search } from '../dist/core/catalog.js'
import { read, load, store } from './database.mjs'

const records = load()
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
    store(r)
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
