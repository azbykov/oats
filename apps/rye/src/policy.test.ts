import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { expect, test } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../shared/src/common/defaults'
import { product } from './product'
import { prompts } from './prompts'

// What Rye must not do, held in place: a session's audio and notes are health data, and
// nothing here may send them off the computer on its own.

const root = resolve(__dirname, '../../..')

/** The file an import in `from` points to, if it is one of ours (not a package). */
function target(from: string, specifier: string) {
  if (!specifier.startsWith('.')) return null
  const base = resolve(dirname(from), specifier)
  const candidates = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]
  return candidates.find((f) => existsSync(f) && statSync(f).isFile()) ?? null
}

/** Every source file reachable from `entry` through imports, type-only ones aside. */
function reachable(entry: string) {
  const seen = new Set<string>()
  const queue = [entry]
  while (queue.length) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    if (!/\.tsx?$/.test(file)) continue
    const source = readFileSync(file, 'utf8')
    const imports = source.matchAll(/(?:^|\n)\s*(?:import|export)\s+(?!type\s)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)
    for (const m of imports) {
      const found = target(file, m[1] ?? m[2])
      if (found) queue.push(found)
    }
  }
  // Forward slashes on every platform, so the paths below read the same on Windows.
  return [...seen].map((f) => relative(root, f).split(sep).join('/'))
}

const windowEntry = join(__dirname, 'renderer/main.tsx')

test('the import walk sees what an entry pulls in', () => {
  // Oats does offer Deepgram: if the walk misses it there, the test below proves nothing.
  const oats = reachable(join(root, 'apps/oats/src/renderer/main.tsx'))
  expect(oats).toContain('shared/src/renderer/src/lib/deepgram.ts')
  expect(oats).toContain('shared/src/renderer/src/lib/transcription.ts')
})

test('no code in the window opens a connection to a transcription service', () => {
  const files = reachable(windowEntry)
  expect(files).toContain('shared/src/renderer/src/lib/transcription.ts')
  expect(files).not.toContain('shared/src/renderer/src/lib/deepgram.ts')
  // No address a socket could be opened to anywhere else either.
  const sockets = files.filter((f) => /\.tsx?$/.test(f) && /wss?:\/\//.test(readFileSync(join(root, f), 'utf8')))
  expect(sockets).toEqual([])
})

test('the page may connect to nothing but itself', () => {
  const html = readFileSync(join(__dirname, 'renderer/index.html'), 'utf8')
  const csp = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1] ?? ''
  const directives = Object.fromEntries(
    csp.split(';').map((d) => d.trim().split(/\s+/)).map(([name, ...values]) => [name, values])
  )
  expect(directives['connect-src']).toEqual(["'self'"])
  expect(directives['default-src']).toEqual(["'self'"])
})

test('cloud transcription and Notion are left out', () => {
  expect(product.features).toEqual({ notion: false, cloudTranscription: false, hidesNames: true })
})

test('the settings Rye starts from keep audio local and short-lived', () => {
  const settings = { ...DEFAULT_SETTINGS, ...product.settings }
  expect(settings.transcriptionProvider).toBe('whisper')
  expect(settings.keepAudioBackup).toBe(false)
  expect(product.audioRetentionDays).toBeLessThanOrEqual(7)
})

test('every request to a model goes through the anonymizer', async () => {
  await import('./install')
  const { product: installed } = await import('../../../shared/src/main/product')
  expect(installed.guard?.hide).toBeTypeOf('function')
  // Not something a setting decides.
  expect(readFileSync(join(__dirname, 'install.ts'), 'utf8')).not.toMatch(/settings/i)
})

test('only one file talks to the models, and it asks the guard first', () => {
  const main = reachable(join(__dirname, 'main.ts')).filter((f) => /\.tsx?$/.test(f))
  const source = (f: string) => readFileSync(join(root, f), 'utf8')
  expect(main.filter((f) => /from '(@anthropic-ai\/sdk|openai)'/.test(source(f)))).toEqual(['shared/src/main/ai.ts'])
  expect(main.filter((f) => /\brunCli\(/.test(source(f))).sort()).toEqual(['shared/src/main/ai-cli.ts', 'shared/src/main/ai.ts'])
  const ai = source('shared/src/main/ai.ts')
  const calls = [...ai.matchAll(/await (?:runOpenAI|runCli|runAnthropic)\(/g)].map((m) => m.index)
  expect(calls).toHaveLength(4)
  expect(Math.min(...calls)).toBeGreaterThan(ai.indexOf('await product.guard?.hide(prompt)'))
  // Sorting notes into folders would send them out on its own.
  expect(prompts.folders).toBeUndefined()
})
