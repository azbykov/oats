import { EventEmitter } from 'node:events'
import { beforeEach, expect, test, vi } from 'vitest'
import type { HideRequest, HideResponse } from './worker'

// The main process's side, with a made-up process in place of the anonymizer.

const fake = vi.hoisted(() => ({ asked: [] as HideRequest[], answer: (_r: HideRequest): HideResponse | 'exit' => 'exit', forks: 0 }))
vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => '/app' },
  utilityProcess: {
    fork: () => {
      fake.forks++
      const proc = Object.assign(new EventEmitter(), {
        kill: () => proc.emit('exit', 0),
        postMessage: (r: HideRequest) => {
          fake.asked.push(r)
          const a = fake.answer(r)
          queueMicrotask(() => (a === 'exit' ? proc.emit('exit', 1) : proc.emit('message', a)))
        }
      })
      return proc
    }
  }
}))
vi.mock('../silo', () => ({ state: { settings: { userName: ' Ирина ', hiddenWords: ['Сабурово'], allowedWords: ['Ромашка'] } }, knownPeople: async () => ['Анна', 'Лев'] }))

import { guard } from './guard'

const hideNames = guard.hide

const prompt = { system: 'S', messages: [{ role: 'user' as const, content: 'Анна' }] }
const hidden = { system: 'S', messages: [{ role: 'user' as const, content: '⟦P1⟧' }] }

beforeEach(() => {
  fake.asked = []
})

test('the therapist and everyone from the notes are known, and the model is told about labels', async () => {
  fake.answer = ({ id }) => ({ id, prompt: hidden, labels: [['⟦P1⟧', 'Анна']] })
  const guarded = await hideNames(prompt)
  expect(fake.asked[0]).toMatchObject({ type: 'hide', known: ['Ирина', 'Анна', 'Лев'], hidden: ['Сабурово'], allowed: ['Ромашка'] })
  expect(guarded.prompt.messages).toEqual(hidden.messages)
  expect(guarded.prompt.system).toMatch(/^S\n[\s\S]*labels in double brackets/)
  expect(guarded.restorer.push('⟦P1⟧')).toBe('Анна')
})

test('without labels the prompt is not explained any', async () => {
  fake.answer = ({ id }) => ({ id, prompt, labels: [] })
  expect((await hideNames(prompt)).prompt.system).toBe('S')
})

test('an error or a crash rejects, and the next request starts a new process', async () => {
  fake.answer = ({ id }) => ({ id, error: 'Nothing was sent: x' })
  await expect(hideNames(prompt)).rejects.toThrow('Nothing was sent: x')
  fake.answer = ({ id }) => ({ id, error: 'Nothing was sent: y', leak: 'Мороз' })
  await expect(hideNames(prompt)).rejects.toMatchObject({ name: 'LeakError', found: 'Мороз' })
  fake.answer = () => 'exit'
  await expect(hideNames(prompt)).rejects.toThrow('Nothing was sent')
  const before = fake.forks
  fake.answer = ({ id }) => ({ id, prompt: hidden, labels: [] })
  await hideNames(prompt)
  expect(fake.forks).toBe(before + 1)
})
