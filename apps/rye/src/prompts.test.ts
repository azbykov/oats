import { expect, test } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../shared/src/common/defaults'
import type { ChatRequest, EnhanceRequest } from '../../../shared/src/common/types'
import { prompts } from './prompts'

// What the search for names can't be relied on to find is left out of the request itself.

const date = 'Tuesday, December 22, 2026'
const meeting = { ref: 'm1', title: 'Сессия', date, daysAgo: 17, attendees: '', notesMarkdown: 'Сон лучше', transcript: '' }

test('no calendar dates: the model gets how long ago it was', () => {
  const enhance = (daysAgo: number) =>
    JSON.stringify(prompts.enhance({ title: '', notesMarkdown: '', transcript: '', template: { title: 'T', sections: [] }, attendees: [], date, daysAgo, needsTitle: false } as unknown as EnhanceRequest, DEFAULT_SETTINGS))
  const chat = JSON.stringify(prompts.chat({ messages: [], context: [meeting], scope: 'all', searched: 1, today: date } as ChatRequest, DEFAULT_SETTINGS))
  expect(chat).toMatch(/17 days ago, on a \w+day/)
  expect(enhance(0)).toContain('today')
  expect(enhance(1)).toContain('yesterday')
  for (const text of [chat, enhance(0), enhance(1), enhance(40)]) expect(text).not.toMatch(/December|2026/)
})

test("the folder's name, often the client's, is not mentioned", () => {
  const req = { messages: [], context: [meeting], scope: 'folder', folderName: 'Анна К.', searched: 3, today: date } as ChatRequest
  expect(JSON.stringify(prompts.chat(req, DEFAULT_SETTINGS))).not.toContain('Анна')
})
