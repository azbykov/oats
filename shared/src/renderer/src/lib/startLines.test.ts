import { describe, expect, it } from 'vitest'
import { OATS_START_LINES, pickStartLine, setStartLines } from './startLines'

describe('start lines', () => {
  it('fit one line and do not repeat', () => {
    expect(OATS_START_LINES.length).toBeGreaterThanOrEqual(20)
    for (const line of OATS_START_LINES) expect(line.length).toBeLessThanOrEqual(36)
    expect(new Set(OATS_START_LINES).size).toBe(OATS_START_LINES.length)
  })

  it('never shows the same line twice in a row', () => {
    setStartLines(['a', 'b', 'c'])
    let prev = pickStartLine(() => 0)
    for (const r of [0, 0.5, 0.99, 0, 0, 0.99, 0.99]) {
      const next = pickStartLine(() => r)
      expect(next).not.toBe(prev)
      prev = next
    }
    setStartLines(['only'])
    expect(pickStartLine()).toBe('only')
    setStartLines(OATS_START_LINES)
  })
})
