// Downloads the name model Rye hides names with (Slovnet NER and its Navec word vectors,
// github.com/natasha, MIT; 29 MB) into apps/rye/resources/ner, from where the build packs it
// into the app. Runs before `dev` and `dist` of Rye and does nothing when the files are there.
//
//   node scripts/fetch-ner.mjs [folder]

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const FILES = [
  {
    name: 'ner.tar',
    url: 'https://storage.yandexcloud.net/natasha-slovnet/packs/slovnet_ner_news_v1.tar',
    sha256: '16c3343a6572ddf0e2b2fc1923113de15a7f5ca5bde90e780dd590418665603e'
  },
  {
    name: 'navec.tar',
    url: 'https://storage.yandexcloud.net/natasha-navec/packs/navec_news_v1_1B_250K_300d_100q.tar',
    sha256: 'f07270833d78523edc5781538d67038e95b43975e4a7ae757c693b687f9cbfca'
  }
]

const folder = resolve(process.argv[2] ?? join(import.meta.dirname, '../apps/rye/resources/ner'))
const hash = (data) => createHash('sha256').update(data).digest('hex')

mkdirSync(folder, { recursive: true })
for (const { name, url, sha256 } of FILES) {
  const file = join(folder, name)
  if (existsSync(file) && hash(readFileSync(file)) === sha256) continue
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${name}: download failed (${res.status})`)
  const data = Buffer.from(await res.arrayBuffer())
  if (hash(data) !== sha256) throw new Error(`${name}: not the file expected, its checksum differs`)
  writeFileSync(`${file}.part`, data)
  renameSync(`${file}.part`, file)
  console.log(`fetch-ner: ${name} -> ${folder}`)
}
