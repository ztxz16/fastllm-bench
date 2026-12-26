// Run from a clean Bench checkout. No network or consumer package manager needed.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const [mode, path, flag] = process.argv.slice(2)
if (!['hub', 'acceptance'].includes(mode) || !path || (flag && flag !== '--check'))
  throw Error('Usage: npm run sync -- <hub|acceptance> <checkout> [--check]')
const expected = mode === 'hub' ? 'spec/engine.v1.schema.json' : 'src/hub.mjs'
if (!existsSync(resolve(path, expected))) throw Error('Unexpected checkout, missing ' + expected)
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
if (git('status', '--porcelain')) throw Error('Commit Bench changes before exporting a snapshot.')
const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'))
const files =
  mode === 'hub'
    ? [
        'core/types.d.ts',
        ...['core/share', 'core/metrics', 'core/report', 'render/text', 'render/canvas'].flatMap((stem) => [
          stem + '.js',
          stem + '.d.ts',
        ]),
      ]
    : ['core/metrics.js']
const contents = new Map(files.map((file) => [file, readFileSync('dist/' + file)]))
const sha256 = Object.fromEntries(
  [...contents].map(([file, data]) => [file, createHash('sha256').update(data).digest('hex')]),
)
const manifest = {
  name,
  version,
  type: 'module',
  private: true,
  source: 'https://github.com/ztxz16/fastllm-bench',
  revision: git('rev-parse', 'HEAD'),
  sha256,
}
contents.set('package.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n'))
const target = resolve(path, 'vendor/fastllm-bench')
for (const [file, data] of contents) {
  const dest = resolve(target, file)
  if (flag !== '--check') {
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, data)
  }
  if (!readFileSync(dest).equals(data)) throw Error('Bench snapshot mismatch in ' + dest)
}
console.log(mode, manifest.version, manifest.revision, 'verified')
