import { describe, expect, it } from 'vitest'
import {
  appCategory,
  applyRules,
  applyStyle,
  cleanDictation,
  joinDictation,
  meterLevel,
  peakWindowRMS,
  splitAtPauses,
  type DictationRules
} from './spelt'

// The TypeScript half of Spelt's text rules (Windows). Each case is how SpeltCore's
// Swift code behaves on the Mac, so the two stay alike.

const rules = (r: Partial<DictationRules>): DictationRules => ({ dictionary: [], replacements: [], styles: {}, ...r })

describe('cleanDictation', () => {
  it('drops non-speech notes and credits', () => {
    expect(cleanDictation('[BLANK_AUDIO] Привет (музыка) *laughs* всем')).toBe('Привет всем')
    expect(cleanDictation('Итак, начнём. Субтитры сделал DimaTorzok')).toBe('Итак, начнём.')
  })

  it('drops a result that is only a known hallucination', () => {
    expect(cleanDictation('Продолжение следует...')).toBe('')
    expect(cleanDictation(' Thank you for watching! ')).toBe('')
    expect(cleanDictation('You')).toBe('')
    expect(cleanDictation('You are right')).toBe('You are right')
  })
})

describe('joinDictation', () => {
  it('adds a space after a word', () => {
    expect(joinDictation('мир', 'т')).toBe(' мир')
  })
  it('adds none after a space, an opening bracket or before punctuation', () => {
    expect(joinDictation('мир', ' ')).toBe('мир')
    expect(joinDictation('мир', '«')).toBe('мир')
    expect(joinDictation(', мир', 'т')).toBe(', мир')
    expect(joinDictation('мир', null)).toBe('мир')
  })
})

describe('applyRules', () => {
  it('puts the dictionary term in place of what was heard, whole words only, ё as е', () => {
    const r = rules({ dictionary: [{ term: 'Oats', heardAs: ['оутс', 'отс'] }, { term: 'ёлка', heardAs: [] }] })
    expect(applyRules('Открой Оутс и ОТС, но не отсек', r, 'other')).toBe('Открой Oats и Oats, но не отсек')
    expect(applyRules('Елка стоит', r, 'other')).toBe('ёлка стоит')
  })

  it('matches a phrase across spaces and commas', () => {
    const r = rules({ dictionary: [{ term: 'GigaAM', heardAs: ['гига ам'] }] })
    expect(applyRules('Это гига, ам.', r, 'other')).toBe('Это GigaAM.')
  })

  it('types the saved text as it is when the whole dictation is the phrase', () => {
    const r = rules({ replacements: [{ say: 'моя почта', text: 'me@example.com' }], styles: { email: 'excited' } })
    expect(applyRules('Моя почта.', r, 'email')).toBe('me@example.com')
    expect(applyRules('Пиши на моя почта.', r, 'other')).toBe('Пиши на me@example.com.')
  })

  it('keeps $ in a replacement literal', () => {
    const r = rules({ replacements: [{ say: 'цена', text: '$1' }] })
    expect(applyRules('Вот цена сейчас', r, 'other')).toBe('Вот $1 сейчас')
  })

  it('applies the style of the app', () => {
    const r = rules({ styles: { work: 'casual' } })
    expect(applyRules('Я опоздаю. Начинайте без меня.', r, 'work')).toBe('Я опоздаю, начинайте без меня')
    expect(applyRules('Я опоздаю. Начинайте без меня.', r, 'personal')).toBe('Я опоздаю. Начинайте без меня.')
  })
})

describe('applyStyle', () => {
  it('casual runs sentences on, keeping I and abbreviations', () => {
    expect(applyStyle("I'm late. I will call. Save me a seat.", 'casual')).toBe("I'm late, I will call, save me a seat")
    expect(applyStyle('Meet me. NASA called.', 'casual')).toBe('Meet me, NASA called')
  })
  it('very casual is lower case with no full stops', () => {
    expect(applyStyle('Hello. See You.', 'very_casual')).toBe('hello, see you')
  })
  it('excited swaps full stops, not ellipses or decimals', () => {
    expect(applyStyle('Great news. It is 3.5 times faster... Wow.', 'excited')).toBe('Great news! It is 3.5 times faster... Wow!')
  })
  it('keeps an ellipsis at the end', () => {
    expect(applyStyle('Well..', 'casual')).toBe('Well..')
  })
})

describe('appCategory', () => {
  it('knows apps by bundle id and by Windows program name', () => {
    expect(appCategory('com.tinyspeck.slackmacgap')).toBe('work')
    expect(appCategory('Slack.exe')).toBe('work')
    expect(appCategory('telegram.exe')).toBe('personal')
    expect(appCategory('notepad.exe')).toBe('other')
    expect(appCategory(null)).toBe('other')
  })
  it('tells sites apart in a browser by the window title', () => {
    expect(appCategory('chrome.exe', 'Inbox (3) - me@example.com - Gmail - Google Chrome')).toBe('email')
    expect(appCategory('browser.exe', 'Входящие — Почта — Яндекс Браузер')).toBe('email')
    expect(appCategory('msedge.exe', 'Claude - Microsoft Edge')).toBe('ai')
    expect(appCategory('msedge.exe', 'Claudette recipes - Microsoft Edge')).toBe('other')
    // A title outside a browser doesn't count.
    expect(appCategory('notepad.exe', 'Gmail notes')).toBe('other')
  })
})

describe('audio', () => {
  const tone = (seconds: number, amplitude: number) =>
    Float32Array.from({ length: seconds * 16_000 }, (_, i) => amplitude * Math.sin(i / 5))

  it('finds the loudest window', () => {
    const samples = new Float32Array(32_000)
    samples.set(tone(0.2, 0.5), 10_000)
    expect(peakWindowRMS(samples)).toBeGreaterThan(0.3)
    expect(peakWindowRMS(new Float32Array(32_000))).toBe(0)
  })

  it('maps loudness to the pill', () => {
    expect(meterLevel(new Float32Array(160))).toBe(0)
    expect(meterLevel(tone(0.1, 1))).toBeCloseTo(1, 1)
  })

  it('cuts a long clip at the pause', () => {
    const samples = tone(30, 0.3)
    samples.fill(0, 15 * 16_000, 15.5 * 16_000)
    const parts = splitAtPauses(samples, 20)
    expect(parts).toHaveLength(2)
    expect(parts[0][1] / 16_000).toBeGreaterThan(14.9)
    expect(parts[0][1] / 16_000).toBeLessThan(15.6)
    expect(parts[1]).toEqual([parts[0][1], samples.length])
    expect(splitAtPauses(tone(5, 0.3), 20)).toEqual([[0, 80_000]])
  })
})
