// Build one offline HTML file with Vite's bundled transform pipeline.
import { build } from 'vite'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
const out = resolve(process.argv[2] || '.local/site/index.html')
const data = Object.fromEntries(
  ['README.md', 'peak.mjs', 'peak.check.mjs'].map((f) => [
    f,
    readFileSync('examples/gpu-shift/' + f, 'utf8'),
  ]),
)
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
  const html = readFileSync(name === 'app' ? 'site/index.html' : 'site/configs.html', 'utf8')
    .replace('/* STYLE */', () => readFileSync('render/library.css', 'utf8'))
    .replace('/* JSQR LICENSE */', () => readFileSync('node_modules/jsqr/LICENSE', 'utf8').replaceAll('&', '&amp;').replaceAll('<', '&lt;'))
    .replace('/* APP */', () => output[0].code.replace(/<\/script/gi, '<\\/script'))
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, html)
  console.log(target)
}
await page('app', out, { CHALLENGE: JSON.stringify(data) })
await page('configs', resolve(dirname(out), 'configs/index.html'), {
  INDEX: readFileSync('.local/catalog/index.json', 'utf8'),
})
