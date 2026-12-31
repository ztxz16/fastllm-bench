import { draw, qrNotice, loadArtwork } from '../dist/render/canvas.js'
import { parseReport } from '../dist/core/import.js'
import { hardware, describe, fmt, markdown } from '../dist/render/text.js'
import { scanShare } from '../dist/render/scan.js'
import { draftLabel, models, parseShare, precisionLabel, shareSummary, shareBase } from '../dist/core/share.js'
const $ = (s) => document.querySelector(s)
$('#qr-notice').textContent = qrNotice
let en = false,
  active
const all = []
const t = (zh, us) => (en ? us : zh)
const copy = {
  scanTitle: ['从速度图获取配置', 'Scan a speed card'],
  scanIntro: [
    '选择或粘贴带二维码的速度图。图片只在本机识别，不会上传。',
    'Choose or paste a card. Images are scanned locally and never uploaded.',
  ],
  choose: ['选择速度图', 'Select image'],
  paste: ['粘贴速度图', 'Paste image'],
  enter: ['已有配置码', 'Enter code'],
  read: ['查看配置', 'View configuration'],
  more: ['查看参数与配置码', 'Parameters and code'],
  install: ['还没有 FastLLM Hub？', 'New to FastLLM Hub?'],
  releases: ['获取 FastLLM Hub ↗', 'Get FastLLM Hub ↗'],
  discuss: ['到测速专区讨论 ↗', 'Discuss in the forum ↗'],
  setup: ['如何选包和安装 ↗', 'Installation guide ↗'],
  after: [
    '安装和模型下载分开进行。核对配置并确认后才会启动。',
    'Model weights are separate. Review your settings in Hub before starting.',
  ],
  back: ['识别另一张速度图', 'Scan another card'],
  online: ['生成扫码引导链接', 'Include setup link in QR'],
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
// Only default to setup links on the official site. Offline exports remain self-contained.
const published = location.origin + location.pathname.replace(/index\.html$/, '') + '#' === shareBase
$('#toggle-link').setAttribute('aria-pressed', String(published))
const cardArt = CARD_ART
let artwork
let loadingArt
function renderCard() {
  const link = $('#toggle-link')
  draw($('canvas'), active, en, !link.hidden && link.getAttribute('aria-pressed') === 'true', artwork)
  if (loadingArt) return
  $('#png').disabled = true
  loadingArt = loadArtwork(cardArt).then((image) => {
    artwork = image
    if (active) renderCard()
    $('#png').disabled = false
  })
}
let reading = 0
const mobile = () =>
  /Android|iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse) and (max-width: 900px)').matches)
function renderShare() {
  const raw = active ? active.share_code : location.hash.slice(1)
  const s = raw && parseShare(raw)
  const landing = !active && !!raw
  document.body.classList.toggle('landing', landing)
  const art = $('#setup-art')
  if (landing && s && !art.hasAttribute('src')) art.src = cardArt
  art.hidden = !landing || !s
  $('#brand span').textContent = landing ? 'FastLLM Hub' : 'FastLLM Bench'
  $('#brand').href = landing ? 'https://fastllm.com.cn/hub' : 'https://fastllm.com.cn'
  $('#shared').hidden = !raw
  $('#shared-valid').hidden = !s
  $('#close-config').hidden = !landing
  $('#copied').textContent = ''
  $('#manual-copy').hidden = true
  $('#manual-copy').value = ''
  $('#code-panel').open = false
  $('#shared-code').value = s ? s.code : ''
  $('#badge').textContent = t('分享配置', 'SHARED SETUP')
  $('#quant').textContent = s ? precisionLabel(s) : ''
  document.title = landing && s
    ? models[s.id][0] + ' · FastLLM Hub'
    : t('FastLLM Bench · 本地推理速度图', 'FastLLM Bench · Local benchmarks')
  $('#shared-title').textContent = s
    ? models[s.id][0]
    : t('配置码无效或版本不受支持', 'Invalid or unsupported configuration')
  const open = $('#open-hub')
  open.removeAttribute('href')
  const discuss = $('#discuss')
  discuss.hidden = true
  discuss.removeAttribute('href')
  if (!s) {
    $('#shared-settings').textContent = t(
      '请检查分享链接是否完整，或重新识别原图。',
      'Check the full link or scan the original again.',
    )
    return
  }
  const ctx = s.options.context
  $('#shared-settings').textContent = [
    s.mode === 'gpu' ? t('全显存', 'GPU') : t('混合推理', 'Hybrid'),
    t('上下文 ', 'Context ') + (ctx % 1024 ? ctx : ctx / 1024 + 'K'),
    t('并发 ', 'Concurrency ') + s.options.concurrency,
    s.draft && draftLabel(s, en),
  ]
    .filter(Boolean)
    .join('   ·   ')
  const budget = $('#budget')
  budget.replaceChildren()
  const metric = (label, value, unit) => {
    const item = document.createElement('div')
    const name = document.createElement('span')
    const amount = document.createElement('strong')
    const suffix = document.createElement('span')
    name.textContent = label
    amount.textContent = value
    suffix.textContent = unit
    suffix.className = 'unit'
    amount.append(suffix)
    item.append(name, amount)
    budget.append(item)
  }
  const gib = (mib) => (mib / 1024).toFixed(1)
  if (s.peak) {
    metric(t('显卡数量', 'GPU count'), s.cards, t('张', ''))
    metric(t('每卡显存', 'VRAM / GPU'), gib(s.peak), 'GiB')
    metric(t('主机内存', 'System RAM'), s.host ? gib(s.host) : '—', s.host ? 'GiB' : '')
  }
  $('#estimate').textContent = s.peak
    ? t('以上为分享方预估，实际占用取决于你的设备。', 'Estimates from the sender. Usage varies by device.')
    : t('在电脑上打开 Hub，检查显存和内存是否充足。', 'Check memory in Hub on your computer.')
  $('#parameters').textContent =
    shareSummary(s, en) + (s.revision ? ' · ' + s.revision : t(' · 权重版本未知', ' · Unknown weights'))
  open.hidden = mobile()
  open.href = 'http://127.0.0.1:17861/#import/' + s.code
  open.textContent = t('在本机 Hub 中核对', 'Review in local Hub')
  const canLink = published && !!parseShare(shareBase + s.code)
  if (canLink) {
    discuss.href = '/forum/new?category=' + encodeURIComponent('测速专区') + '#' + s.code
    discuss.hidden = false
  }
  const send = $('#send-link')
  send.hidden = !canLink && !(mobile() && navigator.share)
  send.classList.toggle('primary', mobile())
  $('#copy-code').classList.toggle('primary', mobile() && send.hidden)
  $('#steps').textContent = mobile()
    ? t('请在电脑上按显卡型号选择安装包。保留分享链接，安装后可继续导入。', 'Choose a build for your GPU on your computer. Keep this link to import the setup after installation.')
    : t('在运行模型的电脑上选择安装包。解压并启动 Hub 后，回到此页核对配置。', 'Choose a build for your GPU. Start Hub, then return here to review the setup.')
  $('#send-link').textContent =
    mobile() && navigator.share ? t('分享给电脑', 'Share to PC') : t('复制分享链接', 'Copy share link')
  $('#copy-code').textContent = t('复制配置码', 'Copy code')
  $('#shared-help').textContent = mobile()
    ? canLink
      ? t('将链接发到电脑，或在电脑上的 Hub 模型库直接粘贴速度图。', 'Open the link on your computer or paste the image into the Hub model library.')
      : t('将配置码发到电脑，在 Hub 模型库首页粘贴配置码或原图。', 'Send the code to your computer. Paste the code or image into the Hub model library.')
    : t(
        '适用于本机 17861 端口。使用桌面端或其他端口时，在模型库粘贴速度图或配置码。',
        'Start the local Hub server on port 17861 first. For desktop or another port, paste the image or code into the model library.',
      )
}
function showCode(raw) {
  const parsed = parseShare(raw)
  if (!parsed) throw Error(t('配置码无效，请检查内容是否完整。', 'Invalid code. Check the full text.'))
  active = undefined
  location.hash = parsed.code
  $('#manual').value = ''
  $('#scan-error').textContent = ''
  render()
  window.scrollTo(0, 0)
}
$('#close-config').onclick = () => {
  history.replaceState(null, '', location.pathname + location.search)
  render()
}
$('#enter-code').onclick = () => {
  $('#by-code').hidden = false
  $('#manual').focus()
}
$('#read-code').onclick = () => {
  reading++
  try {
    showCode($('#manual').value)
  } catch (err) {
    $('#scan-error').textContent = err.message
  }
}
async function scanImage(file) {
  const seq = ++reading
  $('#scan-error').textContent = t('正在识别二维码…', 'Reading QR code…')
  try {
    const code = await scanShare(file)
    if (seq === reading) showCode(code)
  } catch (err) {
    if (seq === reading)
      $('#scan-error').textContent = t(
        err instanceof DOMException ? '无法读取图片，请使用清晰原图。' : err.message,
        'Could not read a Hub code. Try the original PNG or paste the code.',
      )
  }
}
$('#scan-image').onchange = (e) => {
  if (e.target.files[0]) scanImage(e.target.files[0])
  e.target.value = ''
}
$('#paste-image').onclick = async () => {
  try {
    const items = await navigator.clipboard.read()
    for (const item of items) {
      const type = item.types.find((t) => t.startsWith('image/'))
      if (type) return scanImage(await item.getType(type))
    }
  } catch {}
  $('#scan-error').textContent = t(
    '请按 Ctrl+V 粘贴图片，或点「选择速度图」。',
    'Paste with Ctrl+V or choose an image.',
  )
}
document.addEventListener('paste', (e) => {
  const image = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'))
  if (image && !document.body.classList.contains('landing')) {
    e.preventDefault()
    scanImage(image)
  }
})
async function copyValue(link) {
  const field = $('#shared-code')
  const share = link && mobile() && navigator.share
  link = link && published && !!parseShare(shareBase + field.value)
  const value = (link ? shareBase : '') + field.value
  if (!parseShare(value)) return
  if (share) {
    try {
      await navigator.share({ title: $('#shared-title').textContent, ...(link ? { url: value } : { text: value }) })
      return
    } catch (err) {
      if (err.name === 'AbortError') return
    }
  }
  try {
    await navigator.clipboard.writeText(value)
    $('#copied').textContent = link
      ? t('链接已复制，可发送到电脑。', 'Link copied.')
      : t('配置码已复制。', 'Code copied.')
  } catch {
    const manual = $('#manual-copy')
    manual.hidden = false
    manual.value = value
    manual.select()
    $('#copied').textContent = t('已选中，请手动复制。', 'Selected. Copy manually.')
  }
}
$('#open-hub').onclick = () => {
  $('#copied').textContent = t(
    '打不开？请先安装并启动 Hub，再回到本页重试。也可以在模型库首页粘贴原图或配置码。',
    'No connection? Install and start Hub, then try again here. You can also paste the image or code into the model library.',
  )
}
$('#copy-code').onclick = () => copyValue(false)
$('#send-link').onclick = () => copyValue(true)
window.addEventListener('hashchange', () => {
  reading++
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
    $('#toggle-link').hidden = !active.share_code || !parseShare(shareBase + active.share_code)
    if (!published) $('#toggle-link').textContent = t('使用官网引导二维码', 'Include setup link in QR')
    renderCard()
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
$('#toggle-link').onclick = (e) => {
  const target = e.currentTarget
  target.setAttribute('aria-pressed', String(target.getAttribute('aria-pressed') !== 'true'))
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
