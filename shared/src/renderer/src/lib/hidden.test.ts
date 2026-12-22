import { expect, test } from 'vitest'
import { decided } from './hidden'

test('a word is on one list only, once', () => {
  const lists = { hiddenWords: ['Сабурово', 'Вика'], allowedWords: ['Ромашка'] }
  expect(decided(lists, { hide: [' ромашка ', 'вика', ''] })).toEqual({ hiddenWords: ['ромашка', 'вика', 'Сабурово'], allowedWords: [] })
  expect(decided(lists, { hide: ['Дрынза'], allow: ['Вика'] })).toEqual({ hiddenWords: ['Дрынза', 'Сабурово'], allowedWords: ['Вика', 'Ромашка'] })
})
