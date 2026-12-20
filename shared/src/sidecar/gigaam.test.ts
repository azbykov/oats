import { expect, test } from 'vitest'
import { dropFillers, tokensToWords, type TimedToken, type TimedWord } from './gigaam'

// GigaAM's meeting text: words from tokens, and hesitations dropped. The Swift sidecar has the same
// rules (MeetingGigaAM.swift); a case here should hold there too.

const tokens = (...pairs: [string, number][]): TimedToken[] => pairs.map(([text, start]) => ({ text, start }))
const words = (text: string): TimedWord[] => text.split(' ').map((t, i) => ({ text: t, start: i, end: i + 1 }))
const text = (list: TimedWord[]) => list.map((w) => w.text).join(' ')

test('tokens become words: a space starts one, punctuation sticks to the word before', () => {
  const list = tokensToWords(tokens([' На', 0.24], ['ло', 0.32], ['го', 0.44], ['вый', 0.52], [' ко', 0.68], ['декс', 0.76], [',', 0.9], [' да', 1.2]), 2)
  expect(list).toEqual([
    { text: 'Налоговый', start: 0.24, end: 0.68 },
    { text: 'кодекс,', start: 0.68, end: 1.2 },
    { text: 'да', start: 1.2, end: 1.6 }
  ])
})

test('the last word ends within the clip', () => {
  expect(tokensToWords(tokens([' да', 1.9]), 2).at(-1)!.end).toBe(2)
})

test('a lone space token does not make an empty word', () => {
  expect(tokensToWords(tokens([' ', 0.1], ['е', 0.2], ['сли', 0.3]), 1).map((w) => w.text)).toEqual(['если'])
})

test('hesitations go, the sentence stays right', () => {
  expect(text(dropFillers(words('Дальше, э-э, имущество')))).toBe('Дальше, имущество')
  expect(text(dropFillers(words('объектом э-э налога')))).toBe('объектом налога')
  expect(text(dropFillers(words('Э-э, есть определённый')))).toBe('Есть определённый')
  expect(text(dropFillers(words('Да. М-м-м, давайте')))).toBe('Да. Давайте')
  expect(text(dropFillers(words('указывает, э-э.')))).toBe('указывает.')
  expect(text(dropFillers(words('Поэтому ммм')))).toBe('Поэтому')
})

test('"угу" and "ага" are answers, not hesitations', () => {
  expect(text(dropFillers(words('Угу. Потому что')))).toBe('Угу. Потому что')
  expect(text(dropFillers(words('ага, понял')))).toBe('ага, понял')
})

test('dropped hesitations take their times with them', () => {
  const list = dropFillers(words('налога э-э на'))
  expect(list.map((w) => [w.text, w.start])).toEqual([
    ['налога', 0],
    ['на', 2]
  ])
})
