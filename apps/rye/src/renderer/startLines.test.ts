import { describe, expect, it } from 'vitest'
import { RYE_START_LINES } from './startLines'

describe('Rye start lines', () => {
  it('fit one line and do not repeat', () => {
    for (const line of RYE_START_LINES) expect(line.length).toBeLessThanOrEqual(36)
    expect(new Set(RYE_START_LINES).size).toBe(RYE_START_LINES.length)
  })
})
