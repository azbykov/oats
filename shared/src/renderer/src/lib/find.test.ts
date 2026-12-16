import { describe, expect, it } from 'vitest'
import { matchesIn, stepIndex } from './find'

describe('matchesIn', () => {
  it('finds every occurrence, ignoring case', () => {
    expect(matchesIn('Plan the plan. PLAN!', 'plan')).toEqual([
      [0, 4],
      [9, 13],
      [15, 19]
    ])
  })

  it('works with Cyrillic and takes the query literally', () => {
    expect(matchesIn('Тестинг, привет. тестинг', 'ТЕСТ')).toEqual([
      [0, 4],
      [17, 21]
    ])
    expect(matchesIn('a.b axb (c)', 'a.b')).toEqual([[0, 3]])
    expect(matchesIn('f(x) + (c)', '(c)')).toEqual([[7, 10]])
  })

  it('finds nothing for an empty query and trims spaces around it', () => {
    expect(matchesIn('anything', '   ')).toEqual([])
    expect(matchesIn('one two', ' two ')).toEqual([[4, 7]])
  })
})

describe('stepIndex', () => {
  it('goes round at either end', () => {
    expect(stepIndex(2, 1, 3)).toBe(0)
    expect(stepIndex(0, -1, 3)).toBe(2)
    expect(stepIndex(1, 1, 3)).toBe(2)
    expect(stepIndex(0, 1, 0)).toBe(0)
  })
})
