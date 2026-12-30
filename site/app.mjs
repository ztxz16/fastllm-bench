import { draw, qrNotice } from '../dist/render/canvas.js'
import { parseReport } from '../dist/core/import.js'
import { hardware, describe, fmt, markdown } from '../dist/render/text.js'
import { models, parseShare, shareSummary } from '../dist/core/share.js'
const $ = (s) => document.querySelector(s)
$('#qr-notice').textContent = qrNotice
let en = false,
  active
const all = []
const t = (zh, us) => (en ? us : zh)
const copy = {
  library: ['社区配置 ↗', 'Community setups ↗'],
  h: ['你的显卡，跑得有多快？', 'How fast is your GPU?'],
  lead: [
    '用同一段输入测速，生成一张可以复现的速度图。',
    'Measure the same prompt four times and share the results.',
  ],
  load: ['导入本地测速 JSON', 'Import local results'],
  png: ['保存速度图', 'Save PNG'],
  table: ['硬件对比', 'Compare hardware'],
  why: [
    '手动导入多份报告进行对照。口径、上下文、显存上限和命中率不同的结果不能直接比较。',
    'Import multiple reports. Check context, GPU limits, settings and cache hits before comparing.',
  ],
  start: ['第一次测速', 'First run'],
  one: [
    '在推理节点安装 Hub 和对应显卡的 FastQ4，检查显存、磁盘和驱动。',
    'Install Hub and FastQ4 for your GPU. Check memory, disk space and driver.',
  ],
  two: [
    '从 ModelScope 下载权重，或配置已有权重。下面以 Qwen4 NVFP4 为例。',
    'Use existing weights or download from ModelScope. This example uses Qwen4 NVFP4.',
  ],
  three: [
    '在仪表盘选择「四轮测速出图」，也可用下方命令生成数据。',
    'Select the four-round test on the dashboard or capture data from the CLI.',
  ],
  shell: ['模型就绪后，另开终端执行', 'Once ready, open a second terminal'],
  privacy: [
    '离线可用。数据只在当前页面处理，关闭页面即清除。不会自动上传或注册。',
    'Works offline. Reports stay in this tab and are discarded on close. No uploads or registration.',
  ],
  note: [
    '首轮单列，其余三轮取中位数。完全命中时不显示预填充速度。自测数据未经认证，发布前请检查信息。',
    'Round one is separate. Rates use the median of the last three rounds. Fully cached prefill is omitted. Review before sharing. Self-reported only.',
  ],
  challenge: [
    '给本地编程助手五分钟，修好一个排程器的峰值计算。每位助手使用独立的干净目录。',
    'Give a local coding agent five minutes to fix a scheduler. Start each run in a clean workspace.',
  ],
  guide: ['查看题目和验收方法', 'View task and evaluation rules'],
}
const save = (name, blob) => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    typeof blob === 'string' ? new Blob([blob], { type: 'text/plain;charset=utf-8' }) : blob,
  )
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
function table() {
  return [
    [
      'GPU',
      'Model',
      'Quant',
      'Decode (tok/s)',
      'TTFT (ms)',
      'Hit %',
      'R1 Prefill (tok/s)',
      'Engine',
      'Context',
      'Slots',
      'Draft',
      'KV',
      'GPU limit (MiB)',
      'Date',
      'Hub',
      'Driver',
      'Memory mode',
      'Model revision',
    ],
    ...all.map((v) => [
      hardware(v),
      v.model,
      v.quant,
      fmt(v.median.decode),
      fmt(v.median.ttft, 2),
      fmt(v.median.hit * 100),
      fmt(v.rounds[0].prefill),
      v.engine,
      v.config.context,
      v.config.slots,
      v.config.speculative,
      v.config.kv,
      v.config.gpu_budget_mib || '—',
      v.date,
      v.hub,
      v.gpus.map((g) => g.driver).join(' / '),
      v.config.memory,
      v.revision || '—',
    ]),
  ]
}
function renderShare() {
  const raw = active ? active.share_code : location.hash.slice(1)
  const s = raw && parseShare(raw)
  $('#shared').hidden = !raw
  $('#copied').textContent = ''
  $('#copy-code').hidden = $('#shared-code').hidden = !s
  $('#shared-title').textContent = s
    ? models[s.id].slice(0, 2).join(' · ')
    : t('配置码无效或版本不受支持', 'Invalid or unsupported settings code')
  $('#shared-settings').textContent = s ? shareSummary(s, en) : ''
  $('#shared-help').textContent = s
    ? (s.revision
        ? 'Revision ' + s.revision
        : t('参考配置，权重版本未知', 'Reference only, unknown revision')) +
      ' · ' +
      t(
        '在 FastLLM Hub 的「模型库 → 新增启动项 → 导入分享码」粘贴链接或配置码，检查硬件和所需文件，确认后运行。',
        'In FastLLM Hub, open Model library → New entry → Import share code. Paste the link or code, review hardware and files, then confirm to run.',
      )
    : ''
  $('#shared-code').value = s ? s.code : ''
  $('#copy-code').textContent = t('复制配置码', 'Copy settings code')
}
$('#copy-code').onclick = async () => {
  const field = $('#shared-code')
  field.select()
  try {
    await navigator.clipboard.writeText(field.value)
    $('#copied').textContent = t('已复制', 'Copied')
  } catch {
    $('#copied').textContent = t('已选中，请手动复制', 'Selected. Copy manually.')
  }
}
window.addEventListener('hashchange', () => {
  active = undefined
  render()
})
function render() {
  renderShare()
  document.documentElement.lang = en ? 'en' : 'zh-CN'
  $('#language').textContent = t('English', '中文')
  document.querySelectorAll('[data-i]').forEach((el) => (el.textContent = copy[el.dataset.i][+en]))
  $('#csv').hidden = !all.length
  $('#chart').hidden = !active
  if (active) {
    draw($('canvas'), active, en)
    $('#title').textContent = active.model
    $('#summary').textContent = describe(active, en)
  }
  const grid = $('#grid')
  grid.replaceChildren()
  if (!all.length) {
    grid.textContent = t(
      '尚未导入数据。可选取仪表盘或命令行生成的 JSON 文件。',
      'Choose JSON from your dashboard or CLI to get started.',
    )
    return
  }
  const list = document.createElement('table')
  table().forEach((row, i) => {
    const tr = list.insertRow()
    const cell = tr.insertCell()
    if (i) {
      const b = document.createElement('button')
      b.textContent = t('查看', 'View')
      b.onclick = () => {
        active = all[i - 1]
        render()
      }
      cell.append(b)
    }
    for (const v of row) tr.insertCell().textContent = v ?? '—'
  })
  grid.append(list)
}
$('#language').onclick = () => {
  en = !en
  render()
}
$('#upload').onchange = async (e) => {
  let bad = 0
  for (const f of e.target.files) {
    try {
      if (f.size > 65536 || all.length >= 64) throw Error()
      const bytes = await f.arrayBuffer()
      const raw = new TextDecoder(new Uint8Array(bytes)[0] === 255 ? 'utf-16le' : 'utf-8').decode(bytes)
      active = parseReport(JSON.parse(raw))
      all.push(active)
    } catch {
      bad++
    }
  }
  $('#err').textContent = bad
    ? t('已跳过无效或过大的报告，最多导入 64 份。', 'Skipped invalid or oversized files. Limit 64 reports.')
    : ''
  e.target.value = ''
  render()
}
$('#png').onclick = () =>
  $('canvas').toBlob((b) => b && save('fastllm-' + active.date + (en ? '-en' : '-zh') + '.png', b))
$('#md').onclick = () => save('fastllm.md', markdown(active, en))
$('#json').onclick = () => save('fastllm.json', JSON.stringify(active, null, 2))
$('#csv').onclick = () =>
  save(
    'fastllm.csv',
    '\uFEFF' +
      table()
        .map((r) =>
          r
            .map(
              (v) =>
                '"' +
                String(v ?? '')
                  .replace(/^\s*[=+@-]/, "'$&")
                  .replaceAll('"', '""') +
                '"',
            )
            .join(','),
        )
        .join('\r\n'),
  )
for (const [name, content] of Object.entries(CHALLENGE)) {
  const b = document.createElement('button')
  b.textContent = name + ' ↓'
  b.onclick = () => save(name, content)
  $('#files').append(b)
  if (name === 'README.md') $('#guide').textContent = content
}
render()
