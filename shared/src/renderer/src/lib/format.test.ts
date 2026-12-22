import { describe, expect, it } from 'vitest'
import { shortAge, daysSince } from './format'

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

describe('daysSince', () => {
  it('counts midnights, not hours', () => {
    const at = (d: number, h: number) => new Date(2026, 11, d, h)
    expect(daysSince(at(22, 1).toISOString(), at(22, 23))).toBe(0)
    expect(daysSince(at(21, 23).toISOString(), at(22, 1))).toBe(1)
    expect(daysSince(at(5, 12).toISOString(), at(22, 9))).toBe(17)
    expect(daysSince(at(23, 9).toISOString(), at(22, 9))).toBe(0)
  })
})
