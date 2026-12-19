import { expect, test } from 'vitest'
import { EngineSpeed, partialInterval } from './partials'

// The numbers are from docs/asr-ru.md: GigaAM takes ~0.025 s per second of audio on an M1 Pro,
// ~0.3 s on its efficiency cores alone (about an old laptop's speed).

test('before anything is measured: every second, GigaAM less often as the utterance grows', () => {
  expect(partialInterval(3, undefined, false)).toBe(1)
  expect(partialInterval(12, undefined, false)).toBe(1)
  expect(partialInterval(3, undefined, true)).toBe(1)
  expect(partialInterval(12, undefined, true)).toBe(3)
})

test('a fast computer keeps the usual pace', () => {
  expect(partialInterval(12, 0.025, true)).toBe(3)
  expect(partialInterval(12, 0.04, false)).toBe(1.92)
})

test('a slow one spaces partials so they take a quarter of the time', () => {
  // 0.3 s per second of audio, 10 s open: a partial costs 3 s, so one every 12 s.
  expect(partialInterval(10, 0.3, true)).toBeCloseTo(12)
  expect(partialInterval(2, 0.3, true)).toBeCloseTo(2.4)
})

test('too slow for partials: finished lines only', () => {
  expect(partialInterval(5, 0.6, true)).toBeNull()
  expect(partialInterval(5, 0.6, false)).toBeNull()
})

test('the speed follows recent decodes and ignores clips under a second', () => {
  const speed = new EngineSpeed()
  expect(speed.get('gigaam')).toBeUndefined()
  speed.record('gigaam', 0.5, 0.5)
  expect(speed.get('gigaam')).toBeUndefined()
  speed.record('gigaam', 1, 10)
  expect(speed.get('gigaam')).toBeCloseTo(0.1)
  speed.record('gigaam', 3, 10)
  expect(speed.get('gigaam')).toBeCloseTo(0.14)
  expect(speed.get('whisper')).toBeUndefined()
})
