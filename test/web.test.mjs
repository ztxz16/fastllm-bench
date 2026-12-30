import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'

for (const page of ['', 'configs/']) {
  test('standalone and same-origin Bench exports ' + (page || 'index'), () => {
    const local = readFileSync('.local/site/' + page + 'index.html', 'utf8')
    const dir = '.local/web/' + page
    const html = readFileSync(dir + 'index.html', 'utf8')
    assert.match(local, /<script>/)
    assert.doesNotMatch(html, /unsafe-inline|<style|<script>|\sstyle=|\son\w+=/i)
    assert.match(html, /connect-src 'none'/)
    const files = [...html.matchAll(/(?:href|src)="\.\/((?:app|configs)-[0-9a-f]{16}\.(?:css|js))"/g)]
    assert.equal(files.length, 2)
    for (const file of ['index.html', ...files.map(m => m[1])])
      assert.ok(gunzipSync(readFileSync(dir + file + '.gz')).equals(readFileSync(dir + file)))
    if (!page) assert.match(html, /href="https:\/\/fastllm\.com\.cn\/hub"/)
  })
}
