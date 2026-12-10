import { describe, expect, it } from 'vitest'
import { shortAge } from './format'

describe('shortAge', () => {
  const now = Date.parse('2026-12-10T12:00:00.000Z')
  const ago = (ms: number) => new Date(now - ms).toISOString()
  const MIN = 60_000
  const DAY = 24 * 60 * MIN

  it('says how long ago in the fewest letters', () => {
    expect(shortAge(ago(20_000), now)).toBe('now')
    expect(shortAge(ago(5 * MIN), now)).toBe('5m')
    expect(shortAge(ago(3 * 60 * MIN), now)).toBe('3h')
    expect(shortAge(ago(5 * DAY), now)).toBe('5d')
    expect(shortAge(ago(15 * DAY), now)).toBe('2w')
    expect(shortAge(ago(40 * DAY), now)).toBe('1mo')
    expect(shortAge(ago(400 * DAY), now)).toBe('1y')
  })

  it('treats a time a little ahead (another clock) as now', () => {
    expect(shortAge(ago(-30_000), now)).toBe('now')
  })
})
