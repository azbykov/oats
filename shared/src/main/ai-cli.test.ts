import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../common/defaults'

// What Codex is started with when the request had names hidden in it.

const started = vi.hoisted(() => [] as string[][])
vi.mock('node:child_process', () => ({
  execFile: (_f: string, _a: string[], _o: unknown, done: (e: null, out: string) => void) => done(null, ''),
  spawn: (_kind: string, args: string[]) => {
    started.push(args)
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(), kill: () => {} })
    child.stdout.end('{"type":"item.completed","item":{"type":"agent_message","text":"ok"}}\n')
    setImmediate(() => child.emit('close', 0))
    return child
  }
}))

import { runCli } from './ai-cli'

let home = ''
const run = async (guarded: boolean) => {
  let text = ''
  await runCli('codex', DEFAULT_SETTINGS, 'S', [{ role: 'user', content: 'Q' }], new AbortController().signal, (d) => (text += d), undefined, guarded)
  return text
}

beforeEach(() => {
  started.length = 0
  home = mkdtempSync(join(tmpdir(), 'codex-home-'))
  vi.stubEnv('CODEX_HOME', home)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

test("a guarded request leaves out Codex's config, date, skills, web search and shell", async () => {
  expect(await run(true)).toBe('ok')
  expect(started[0]).toEqual(expect.arrayContaining(['--ignore-user-config', 'include_environment_context=false', 'skills.include_instructions=false', 'web_search="disabled"', 'features.shell_tool=false', 'features.apps=false']))
})

test("a guarded request is not sent along with the user's own instructions for Codex", async () => {
  writeFileSync(join(home, 'AGENTS.md'), 'Меня зовут Анна')
  await expect(run(true)).rejects.toThrow('Nothing was sent')
  expect(started).toEqual([])
  writeFileSync(join(home, 'AGENTS.md'), ' \n')
  expect(await run(true)).toBe('ok')
})

test('without a guard Codex is started as before', async () => {
  writeFileSync(join(home, 'AGENTS.md'), 'Always answer briefly')
  expect(await run(false)).toBe('ok')
  expect(started[0]).not.toContain('--ignore-user-config')
})
