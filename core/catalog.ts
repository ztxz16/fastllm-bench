import { models, parseShare, shareSummary, type SharedLaunch } from './share.js'
import { measure, summarizeBench, workload, type Round } from './metrics.js'
import { parseReport } from './import.js'

export type GPU = { name: string; sm: number; mib: number }
export type Run = {
  code: string
  date: string
  gpus: GPU[]
  origin: 'capture' | 'acceptance' | 'community' | 'local'
  engineBuild: string | null
  runtime: string | null
  hub: string | null
  driver: string | null
  ram: number | null
  timings: number[][]
}
export type Catalog = { schema: 'fastllm.catalog.v1'; workload: typeof workload.id; runs: Run[] }
const positive = (n: number) => Number.isSafeInteger(n) && n > 0
const clean = (s: unknown) => (typeof s === 'string' && /^[a-z\d][a-z\d ._+-]{0,90}$/i.test(s) ? s : null)
const normalize = (name: string) =>
  name
    .toLowerCase()
    .replace(/\b(nvidia|geforce)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
export const hardwareKey = (g: GPU) => [normalize(g.name), g.sm, Math.round(g.mib / 1024)].join(':')
const hardwareSet = (gpus: GPU[]) => gpus.map(hardwareKey).sort().join('|')
export function hardwareLabel(gpus: GPU[]) {
  const labels = gpus.map(
    (g) =>
      g.name.replace(/^NVIDIA /i, '') +
      (/\b\d+\s*G(i?B)?\b/i.test(g.name) ? '' : ' ' + Math.round(g.mib / 1024) + ' GiB'),
  )
  return labels.every((l) => l === labels[0]) ? labels[0] + ' × ' + labels.length : labels.join(' + ')
}

function device(g: GPU): GPU {
  const name = clean(g?.name)
  if (!name || !normalize(name) || !positive(g.sm) || g.sm > 999 || !positive(g.mib) || g.mib > 1048576)
    throw Error('缺少真实显卡型号、SM 或物理显存')
  return { name, sm: g.sm, mib: g.mib }
}
function timings(r: Round) {
  return [r.prompt, r.cached, r.tokens, r.first_us, r.last_us]
}
function unpack(values: number[]) {
  if (!Array.isArray(values) || values.length !== 5) throw Error('无效的逐轮数据')
  const [prompt, cached, tokens, first_us, last_us] = values
  return measure({ prompt, cached, tokens, first_us, last_us, done: true, finish: 'stop' })
}
function requirePhysical(input: unknown) {
  const source = input as {
    simulated?: boolean
    simulation?: boolean
    synthetic?: boolean
    simulated_sm?: unknown
  }
  if (source?.simulated || source?.simulation || source?.synthetic || source?.simulated_sm != null)
    throw Error('仅收录真实硬件实测')
}
export function fromReport(input: unknown): Run {
  requirePhysical(input)
  const source = input as { schema?: string; engine?: { id?: string }; model?: { id?: string } }
  const report = parseReport(input)
  const s = report.share_code && parseShare(report.share_code)
  if (!s || !s.options.speculative || s.cards !== report.gpus.length || report.quant !== models[s.id][1])
    throw Error('配置码、精度或使用的显卡数量不完整')
  if (source.schema === 'fastllm.capture.v1' && (s.id !== source.model?.id || s.id !== source.engine?.id))
    throw Error('模型 ID 不一致')
  return {
    code: s.code,
    date: report.date,
    gpus: report.gpus.map((g) => device({ name: g.name ?? '', sm: g.sm ?? 0, mib: g.mib ?? 0 })),
    origin: 'capture',
    engineBuild: null,
    runtime: null,
    hub: clean(report.hub),
    driver: clean(report.gpus[0].driver),
    ram: report.ram_mib,
    timings: report.rounds.map(timings),
  }
}

export function configKey(s: SharedLaunch) {
  // Decoded keys are in format order. Do not split configurations by the sender's memory estimates.
  const key: unknown[] = [s.id, s.revision, s.mode, s.draft, s.options]
  if (s.engineBuild || s.draftRevision) key.push(s.engineBuild, s.draftRevision)
  return JSON.stringify(key)
}
export function runKey(r: Run) {
  const s = parseShare(r.code)
  if (!s) throw Error('无效配置码')
  return JSON.stringify([configKey(s), hardwareSet(r.gpus), r.timings])
}

function check(r: Run, local: boolean): Run {
  requirePhysical(r)
  const s = parseShare(r?.code)
  if (
    !s ||
    !s.options.speculative ||
    !Array.isArray(r.gpus) ||
    r.gpus.length !== s.cards ||
    !Array.isArray(r.timings) ||
    r.timings.length !== workload.rounds ||
    typeof r.date !== 'string' ||
    !/^\d{4}-\d\d-\d\d$/.test(r.date) ||
    new Date(r.date).toISOString().slice(0, 10) !== r.date ||
    (r.ram != null && (!positive(r.ram) || r.ram > 16777216))
  )
    throw Error('配置或硬件记录无效')
  const rows = r.timings.map(unpack)
  if (!local && !['capture', 'acceptance', 'community', 'local'].includes(r.origin)) throw Error('来源无效')
  if (rows.some((v) => v.prompt + v.tokens > s.options.context!)) throw Error('实测长度超出上下文')
  summarizeBench(rows)
  return {
    code: s.code,
    date: r.date,
    gpus: r.gpus.map(device),
    origin: local ? 'local' : r.origin,
    engineBuild: clean(r.engineBuild),
    runtime: clean(r.runtime),
    hub: clean(r.hub),
    driver: clean(r.driver),
    ram: r.ram ?? null,
    timings: rows.map(timings),
  }
}

export function catalog(records: Run[], local = false): Catalog {
  const unique = new Map<string, Run>()
  for (const entry of records) {
    const r = check(entry, local)
    const key = runKey(r)
    if (!unique.has(key)) unique.set(key, r)
  }
  return { schema: 'fastllm.catalog.v1', workload: workload.id, runs: [...unique.values()] }
}
export function readCatalog(value: unknown, local = true) {
  const data = value as Catalog
  if (data?.schema !== 'fastllm.catalog.v1') return catalog([fromReport(value)], local)
  requirePhysical(data)
  if (data.workload !== workload.id || !Array.isArray(data.runs) || data.runs.length > 10000)
    throw Error('不支持的配置库')
  return catalog(data.runs, local)
}

export type Match = 'exact' | 'similar' | 'other' | 'unknown'
export function match(gpus: GPU[], node: GPU[]): Match {
  if (!node.length) return 'unknown'
  if (hardwareSet(gpus) === hardwareSet(node)) return 'exact'
  return gpus.every((g) => node.some((n) => n.sm === g.sm)) ? 'similar' : 'other'
}

function median(items: number[]) {
  const a = [...items].sort((a, b) => a - b)
  return (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2
}

function sample(run: Run) {
  const rows = run.timings.map(unpack)
  const m = summarizeBench(rows)
  return { run, rows, decode: m.decode!, ttft: m.ttft!, hit: m.hit, first: rows[0] }
}
type Sample = ReturnType<typeof sample>
function group(sample: Sample) {
  const { run, rows } = sample
  const s = parseShare(run.code)!
  // An exact GPU match does not establish a shared checkpoint or equivalent CPU offload.
  return JSON.stringify([
    hardwareSet(run.gpus),
    s.id,
    s.revision,
    s.mode,
    s.options.precision,
    run.origin,
    run.engineBuild,
    run.runtime,
    run.driver,
    run.hub,
    s.options.context,
    s.options.concurrency,
    s.options.prefix_cache,
    rows.map((v) => [v.prompt, v.cached, v.tokens]),
    s.mode === 'hybrid' ? run.ram : null,
  ])
}
export function aggregate(data: Catalog) {
  const buckets = new Map<string, Sample[]>()
  for (const r of data.runs) {
    const row = sample(r)
    const key = configKey(parseShare(r.code)!) + group(row)
    const bucket = buckets.get(key)
    if (bucket) bucket.push(row)
    else buckets.set(key, [row])
  }
  return [...buckets.values()].map((samples) => {
    samples.sort((a, b) => b.run.date.localeCompare(a.run.date))
    const latest = samples[0]
    const r = latest.run
    const s = parseShare(r.code)!
    const [name, quant, engine] = models[s.id]
    const speeds = samples.map((v) => v.decode)
    return {
      s,
      name,
      quant,
      engine,
      samples,
      group: group(latest),
      gpus: r.gpus,
      date: r.date,
      origin: r.origin,
      gpu: hardwareLabel(r.gpus),
      decode: median(speeds),
      low: Math.min(...speeds),
      high: Math.max(...speeds),
      ttft: median(samples.map((v) => v.ttft)),
      hit: median(samples.map((v) => v.hit)),
      prefill: latest.first.prefill === null ? null : median(samples.map((v) => v.first.prefill!)),
      comparable: !!(
        s.revision &&
        r.engineBuild &&
        r.runtime &&
        s.mode === 'gpu' &&
        s.options.speculative !== 'dflash2' &&
        s.peak &&
        r.origin !== 'local'
      ),
      detail: shareSummary(s),
    }
  })
}
export type Entry = ReturnType<typeof aggregate>[number]
export type Query = {
  text?: string
  model?: string
  mode?: string
  gpu?: string
  cards?: number
  context?: number
  exact?: boolean
  sort?: 'decode' | 'ttft' | 'date'
  speculative?: string
}
export function search(entries: Entry[], q: Query = {}, node: GPU[] = []) {
  const words = (q.text ?? '').toLowerCase().trim().split(/\s+/)
  const rows = entries.filter((e) => {
    const s = e.s
    const text = [
      e.name,
      e.quant,
      e.engine,
      s.id,
      e.gpu,
      e.engine === 'fasthy4flash' ? '混元 Hunyuan' : e.engine === 'fastq4' ? '通义千问' : '',
      s.options.context && s.options.context % 1024 === 0 ? s.options.context / 1024 + 'K' : '',
      e.detail,
      ...e.gpus.map((g) => g.name + ' SM' + g.sm),
    ]
      .join(' ')
      .toLowerCase()
    return (
      words.every(
        (w) => text.includes(w) ||
          (!/\d\.\d/.test(w) && normalize(w) !== '' && normalize(text).includes(normalize(w))),
      ) &&
      (!q.gpu || hardwareSet(e.gpus) === q.gpu) &&
      (!q.model || s.id === q.model) &&
      (!q.cards || e.gpus.length === q.cards) &&
      (!q.mode || q.mode === s.mode) &&
      (!q.speculative || q.speculative === s.options.speculative) &&
      (s.options.context ?? 0) >= (q.context ?? 0) &&
      (!q.exact || match(e.gpus, node) === 'exact')
    )
  })
  const best = new Map<string, { decode: number; ttft: number; count: number }>()
  for (const e of rows) {
    if (!e.comparable) continue
    const v = best.get(e.group)
    best.set(e.group, {
      decode: Math.max(v?.decode ?? 0, e.decode),
      ttft: Math.min(v?.ttft ?? Infinity, e.ttft),
      count: (v?.count ?? 0) + 1,
    })
  }
  const score = { exact: 0, similar: 1, unknown: 2, other: 2 }
  return rows
    .map((e) => {
      const fit = match(e.gpus, node)
      const top = best.get(e.group)
      const ranked = e.comparable && top && top.count > 1 && (fit === 'exact' || fit === 'unknown')
      return {
        ...e,
        fit,
        fastest: !!ranked && top!.decode === e.decode,
        quickest: !!ranked && top!.ttft === e.ttft,
      }
    })
    .sort(
      (a, b) =>
        score[a.fit] - score[b.fit] ||
        (q.sort === 'ttft'
          ? a.ttft - b.ttft
          : q.sort === 'date'
            ? b.date.localeCompare(a.date)
            : b.decode - a.decode),
    )
}
export { hardwareSet }
