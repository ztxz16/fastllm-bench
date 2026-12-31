// An offline file contains everything it needs. The hosted build uses same-origin
// scripts and styles so it also works under the website's production CSP.
import { build } from 'vite'
import { readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'

const hosted = process.argv[2] === '--web'
const out = resolve(hosted ? '.local/web/index.html' : process.argv[2] || '.local/site/index.html')
const data = Object.fromEntries(
  ['README.md', 'peak.mjs', 'peak.check.mjs'].map((f) => [
    f,
    readFileSync('examples/gpu-shift/' + f, 'utf8'),
  ]),
)

function publish(path, contents) {
  writeFileSync(path, contents)
  if (hosted) writeFileSync(path + '.gz', gzipSync(contents, { level: 9 }))
}
async function page(name, target, define) {
  const { output } = await build({
    configFile: false,
    logLevel: 'error',
    define,
    build: {
      write: false,
      target: 'es2022',
      rollupOptions: { input: 'site/' + name + '.mjs', output: { format: 'iife' } },
    },
  })
  if (output.length !== 1) throw Error('Expected a standalone script')
  const script = output[0].code
  let html = readFileSync(name === 'app' ? 'site/index.html' : 'site/configs.html', 'utf8')
    .replace('/* SETUP */', () => readFileSync('site/setup.css', 'utf8'))
    .replace('/* STYLE */', () => readFileSync('render/library.css', 'utf8'))
    .replace('/* JSQR LICENSE */', () => readFileSync('node_modules/jsqr/LICENSE', 'utf8').replaceAll('&', '&amp;').replaceAll('<', '&lt;'))
  mkdirSync(dirname(target), { recursive: true })
  if (hosted) {
    // Keep the upload directory free of obsolete, content-addressed builds.
    for (const file of readdirSync(dirname(target))) {
      if (/^(?:configs|app)-[a-f0-9]{16}\.(?:css|js)(?:\.gz)?$/.test(file))
        unlinkSync(resolve(dirname(target), file))
    }
    function asset(extension, content) {
      const hash = createHash('sha256').update(content).digest('hex').slice(0, 16)
      const file = name + '-' + hash + '.' + extension
      publish(resolve(dirname(target), file), content)
      return './' + file
    }
    html = html
      .replaceAll("'unsafe-inline'", "'self'")
      .replace(/<style>([\s\S]*?)<\/style>/, (_, css) => '<link rel="stylesheet" href="' + asset('css', css) + '">')
      .replace('<script>/* APP */</script>', '<script src="' + asset('js', script) + '"></script>')
      .replaceAll('href="configs/index.html"', 'href="./configs/"')
      .replaceAll('href="../index.html"', 'href="../"')
    if (/<style\b|<script(?! src=)|\s(?:on\w+|style)=|unsafe-inline/i.test(html)) throw Error('Inline content in ' + target)
  } else {
    html = html.replace('/* APP */', () => script.replace(/<\/script/gi, '<\\/script'))
  }
  publish(target, html)
  console.log(target)
}
await page('app', out, {
  CHALLENGE: JSON.stringify(data),
  CARD_ART: JSON.stringify('data:image/webp;base64,' + readFileSync('render/accelerator.webp').toString('base64')),
})
await page('configs', resolve(dirname(out), 'configs/index.html'), {
  INDEX: readFileSync('.local/catalog/index.json', 'utf8'),
})
