import { beforeEach, expect, test, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../common/defaults'
import type { AiStreamEvent, ChatRequest } from '../common/types'
import type { Guard } from './anonymizer'

// What leaves run() and what comes back, with a made-up model in place of the CLI.

type Push = (delta: string) => void
const model = vi.hoisted(() => ({ calls: [] as unknown[][], reply: (_push: Push, _signal: AbortSignal): Promise<void> | void => {} }))
vi.mock('./ai-cli', () => ({
  runCli: async (_kind: string, _s: unknown, system: string, messages: unknown, signal: AbortSignal, push: Push, sending: () => void) => {
    sending()
    model.calls.push([system, messages])
    await model.reply(push, signal)
  }
}))

import { abort, chat, lastSent } from './ai'
import { anonymize, LeakError } from './anonymizer'
import { setProduct } from './product'

const settings = { ...DEFAULT_SETTINGS, aiProvider: 'claude-cli' as const }
const prompts = { chat: () => ({ system: 'Клиент: Мария', messages: [{ role: 'user' as const, content: 'Как Марии?' }] }), enhance: vi.fn() }
const hide: Guard['hide'] = (p) => anonymize(p, [{ name: 'Мария', forms: ['Марии'] }])

async function ask(g?: Guard['hide']) {
  setProduct({} as never, prompts, g && { hide: g, unsure: vi.fn(), forms: vi.fn() })
  const events: AiStreamEvent[] = []
  await chat('1', settings, {} as ChatRequest, (e) => events.push(e))
  return events
}
const shown = (events: AiStreamEvent[]) => events.map((e) => (e.type === 'delta' ? e.text : '')).join('')

beforeEach(() => {
  model.calls = []
  model.reply = (push) => ['Это ⟦', 'P1', '⟧.'].forEach(push)
})

test('with a guard the model sees labels and the window sees names', async () => {
  const events = await ask(hide)
  expect(model.calls).toEqual([['Клиент: ⟦P1⟧', [{ role: 'user', content: 'Как ⟦P1⟧?' }]]])
  expect(shown(events)).toBe('Это Мария.')
  expect(events.at(-1)).toEqual({ type: 'done', text: 'Это Мария.' })
})

test('without one the request and the reply pass as they are', async () => {
  const events = await ask()
  expect(model.calls).toEqual([['Клиент: Мария', [{ role: 'user', content: 'Как Марии?' }]]])
  expect(events).toEqual([...['Это ⟦', 'P1', '⟧.'].map((text) => ({ type: 'delta', text })), { type: 'done', text: 'Это ⟦P1⟧.' }])
})

test('when the guard refuses, nothing is sent', async () => {
  const events = await ask(() => {
    throw new Error('Nothing was sent')
  })
  expect(model.calls).toEqual([])
  expect(events).toEqual([{ type: 'error', message: 'Nothing was sent' }])
})

test('stopped while names were being hidden, nothing is sent', async () => {
  const events = await ask(async (p) => {
    abort('1')
    return hide(p)
  })
  expect(model.calls).toEqual([])
  expect(events).toEqual([{ type: 'done', text: '' }])
})

test('a reply stopped or broken off keeps the text that was held back', async () => {
  model.reply = (push) => {
    push('Это ⟦P1')
    abort('1')
    throw new Error('aborted')
  }
  expect((await ask(hide)).at(-1)).toEqual({ type: 'done', text: 'Это ⟦P1' })
  model.reply = (push) => {
    push('Это ⟦P1')
    throw new Error('offline')
  }
  const events = await ask(hide)
  expect(shown(events)).toBe('Это ⟦P1')
  expect(events.at(-1)).toEqual({ type: 'error', message: 'offline' })
})

test('what was sent is remembered with labels, and only if it was sent', async () => {
  await ask(hide)
  const sent = lastSent()
  expect(sent).toMatchObject({ to: 'claude-cli', system: 'Клиент: ⟦P1⟧', messages: [{ role: 'user', content: 'Как ⟦P1⟧?' }] })
  await ask(() => {
    throw new Error('Nothing was sent')
  })
  await ask()
  expect(lastSent()).toBe(sent)
})

test('a word that could not be hidden is named apart from the message', async () => {
  const events = await ask(() => {
    throw new LeakError('Мороз')
  })
  expect(events).toEqual([{ type: 'error', message: expect.stringContaining('Мороз'), word: 'Мороз' }])
})
