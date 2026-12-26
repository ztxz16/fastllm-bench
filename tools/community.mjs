import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { aggregate, catalog } from '../dist/core/catalog.js'
import { reviewSubmission, submission, trust } from '../dist/core/community.js'
import { queue, service } from './service.mjs'
import { keygen, publish } from './publish.mjs'
import { read } from './database.mjs'

const [action, id, ...rest] = process.argv.slice(2)
const dir = '.local/community'
mkdirSync(dir, { recursive: true })
const feed = join(dir, 'catalog.json')
if (action === 'keygen') console.log('Public key:', keygen(id))
else if (action === 'publish') console.log(await publish(feed, Number(id), rest[0], 'database', trust))
else {
  const inbox = queue(join(dir, 'inbox.sqlite'))
  if (action === 'serve') {
    const port = Number(id || 17982)
    service(inbox, feed).listen(port, '127.0.0.1', () =>
      console.log('Listening on http://127.0.0.1:' + port + '/bench/api/v1/'),
    )
  } else
    try {
      if (action === 'import') {
        const data = read(id)
        console.log(inbox.submit(data.run ? data : submission(data)))
      } else if (action === 'approve' || action === 'reject')
        inbox.decide(id, action === 'approve' ? 'approved' : 'rejected', rest.join(' '))
      else if (action === 'list' || action === 'show') {
        for (const item of action === 'list' ? inbox.list() : [inbox.get(id)]) {
          const run = reviewSubmission(JSON.parse(item.body))
          const [e] = aggregate(catalog([run]))
          console.log(
            item.id,
            item.status,
            item.received,
            e.gpu,
            e.name,
            e.quant,
            e.decode.toFixed(2) + ' tok/s',
            e.ttft.toFixed(2) + ' ms',
          )
          if (action === 'show')
            console.log(e.detail, {
              run,
              options: e.s.options,
              revision: e.s.revision,
              reviewed: item.decided,
              reason: item.reason,
            })
        }
      } else throw Error('Expected serve, import, list, show, approve, reject, keygen or publish')
    } finally {
      inbox.close()
    }
}
