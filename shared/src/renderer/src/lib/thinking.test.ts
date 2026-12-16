import { describe, expect, it } from 'vitest'
import { nextThinkingWord, THINKING_WORDS } from './thinking'

describe('nextThinkingWord', () => {
  it('starts the list at "Thinking…"', () => {
    expect(THINKING_WORDS[0]).toBe('Thinking…')
  })

  it('never repeats the word showing', () => {
    for (const r of [0, 0.3, 0.6, 0.999]) {
      expect(nextThinkingWord('Thinking…', () => r)).not.toBe('Thinking…')
      expect(nextThinkingWord('Milling…', () => r)).not.toBe('Milling…')
    }
  })

  it('can come back to "Thinking…"', () => {
    expect(nextThinkingWord('Milling…', () => 0)).toBe('Thinking…')
  })
})
