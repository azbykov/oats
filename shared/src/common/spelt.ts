import type { DictationStyle } from './types'

// The parts of Spelt's engine (native/spelt/Sources/SpeltCore) that don't touch the
// system, in TypeScript for Windows, where SpeltCore can't run: cleaning up what the
// model heard, the dictionary, replacements and styles, which app the text goes into,
// and the audio arithmetic. The Swift and TypeScript copies must behave alike: a change
// here goes into TextRules.swift / TextCleanup.swift / AudioRecorder.swift too, and the
// cases in spelt.test.ts are the ones both are held to.

// ---- TextCleanup.swift ----

/** Phrases Whisper invents on silence or noise (subtitle credits). The whole result is dropped. */
const HALLUCINATIONS = new Set([
  'продолжение следует',
  'спасибо за просмотр',
  'спасибо за внимание',
  'субтитры сделал dimatorzok',
  'субтитры создавал dimatorzok',
  'субтитры делал dimatorzok',
  'редактор субтитров а.синецкая корректор а.кулакова',
  'подписывайтесь на канал',
  'thank you for watching',
  'thanks for watching',
  'you'
])

/** Credits that sometimes get appended to real text. */
const TRAILING_JUNK = [
  'Субтитры сделал DimaTorzok',
  'Субтитры создавал DimaTorzok',
  'Редактор субтитров А.Синецкая Корректор А.Кулакова',
  'Продолжение следует...'
]

// Only the syntax characters: the patterns use the u flag, where "\-" is an error.
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Post-processing of raw model output: non-speech notes, credits, hallucinated phrases. */
export function cleanDictation(raw: string): string {
  let text = raw
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\((?:музыка|music|смех|laughs?|applause|аплодисменты)\)/giu, ' ')
    .replace(/\*[^*]{1,40}\*/g, ' ')
  for (const junk of TRAILING_JUNK) text = text.replace(new RegExp(escapeRegExp(junk), 'giu'), ' ')
  text = text.replace(/\s+/g, ' ').trim()
  return isHallucination(text) ? '' : text
}

export function isHallucination(text: string): boolean {
  const normalized = text
    .toLowerCase()
    .replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, '')
    .replace(/[.!?…]+$/u, '')
  return !normalized || HALLUCINATIONS.has(normalized)
}

/**
 * Adds a leading space when the cursor sits right after a word, so consecutive
 * dictations don't glue together. `previous` is the character before the caret, if known.
 */
export function joinDictation(text: string, previous: string | null | undefined): string {
  if (!previous || !text) return text
  if (/\s/u.test(previous) || '([{«"\'“/-'.includes(previous)) return text
  if ('.,!?;:)]}»…'.includes(text[0])) return text
  return ` ${text}`
}

// ---- TextRules.swift ----

export interface DictationRules {
  dictionary: { term: string; heardAs: string[] }[]
  replacements: { say: string; text: string }[]
  /** By app category; a category not here keeps the text as recognised. */
  styles: Partial<Record<string, DictationStyle>>
}

/** A phrase as a pattern: any case, words apart by spaces or commas, е and ё alike. */
function body(phrase: string): string | null {
  const words = phrase.split(/[\s,]+/u).filter(Boolean)
  if (!words.length) return null
  return words.map((w) => escapeRegExp(w).replace(/[ёЁ]/g, 'е').replace(/[еЕ]/g, '[её]')).join('[\\s,]+')
}

function replacing(phrases: string[], text: string, replacement: string): string {
  let out = text
  for (const phrase of phrases) {
    const b = body(phrase)
    if (!b) continue
    // Whole words only; a function keeps "$" in the replacement literal.
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${b}(?![\\p{L}\\p{N}])`, 'giu'), () => replacement)
  }
  return out
}

function isWhole(phrase: string, text: string): boolean {
  const b = body(phrase)
  return !!b && new RegExp(`^\\s*${b}[\\s.,!?…]*$`, 'iu').test(text)
}

/** The dictionary, then replacements, then the app's style. */
export function applyRules(text: string, rules: DictationRules, category: AppCategory): string {
  let out = text
  for (const t of rules.dictionary) {
    if (t.term) out = replacing([...t.heardAs, t.term], out, t.term)
  }
  for (const r of rules.replacements) {
    if (!r.say) continue
    // The whole dictation is the phrase: type the saved text as it is, no full stop, no style.
    if (isWhole(r.say, out)) return r.text
    out = replacing([r.say], out, r.text)
  }
  const style = rules.styles[category]
  return style ? applyStyle(out, style) : out
}

const PRONOUN_I = new Set(['I', "I'm", 'I’m', "I've", 'I’ve', "I'll", 'I’ll', "I'd", 'I’d'])

/** "late. Save me" → "late, save me", keeping "I" and abbreviations. */
function runOn(text: string): string {
  return text.replace(/(?<!\.)\.(\s+)(\p{L}[\p{L}'’]*)/gu, (_m, space: string, word: string) => {
    const [first, ...restChars] = Array.from(word)
    const rest = restChars.join('')
    const lower = !PRONOUN_I.has(word) && rest === rest.toLowerCase()
    return `,${space}${lower ? first.toLowerCase() + rest : word}`
  })
}

function dropFinalStop(text: string): string {
  const trimmed = text.trim()
  return trimmed.endsWith('.') && !trimmed.endsWith('..') ? trimmed.slice(0, -1) : trimmed
}

/** Granola's four styles: they move capital letters and punctuation, never words. */
export function applyStyle(text: string, style: DictationStyle): string {
  switch (style) {
    case 'formal':
      return text
    case 'casual':
      return dropFinalStop(runOn(text))
    case 'very_casual':
      return dropFinalStop(runOn(text)).toLowerCase()
    case 'excited':
      return text.replace(/(?<!\.)\.(?![.\p{N}])/gu, '!')
  }
}

// ---- AppCategory (TextRules.swift) ----

export type AppCategory = 'email' | 'work' | 'personal' | 'ai' | 'other'

/**
 * An app by its id: a macOS bundle id, or on Windows the program's file name in lower
 * case ("slack.exe").
 */
const APPS: Record<string, AppCategory> = {
  // Email
  'com.apple.mail': 'email', 'com.microsoft.Outlook': 'email', 'com.readdle.SparkDesktop': 'email',
  'com.readdle.smartemail-Mac': 'email', 'com.superhuman.electron': 'email', 'com.mimestream.Mimestream': 'email',
  'it.bloop.airmail2': 'email', 'io.canarymail.mac': 'email', 'com.freron.MailMate': 'email',
  'outlook.exe': 'email', 'olk.exe': 'email', 'hxoutlook.exe': 'email', 'thunderbird.exe': 'email',
  'mailspring.exe': 'email', 'superhuman.exe': 'email', 'mailclient.exe': 'email',
  // Messengers for work
  'com.tinyspeck.slackmacgap': 'work', 'com.microsoft.teams2': 'work', 'com.microsoft.teams': 'work',
  'com.hnc.Discord': 'work', 'com.mattermost.desktop': 'work', 'ru.yandex.messenger': 'work',
  'slack.exe': 'work', 'ms-teams.exe': 'work', 'teams.exe': 'work', 'discord.exe': 'work', 'mattermost.exe': 'work',
  // Personal messengers
  'com.apple.MobileSMS': 'personal', 'net.whatsapp.WhatsApp': 'personal', 'desktop.WhatsApp': 'personal',
  'ru.keepcoder.Telegram': 'personal', 'org.telegram.desktop': 'personal', 'com.facebook.archon': 'personal',
  'org.whispersystems.signal-desktop': 'personal', 'com.viber.osx': 'personal',
  'telegram.exe': 'personal', 'whatsapp.exe': 'personal', 'whatsapp.root.exe': 'personal', 'signal.exe': 'personal',
  'viber.exe': 'personal', 'messenger.exe': 'personal',
  // AI chats
  'com.anthropic.claudefordesktop': 'ai', 'com.openai.chat': 'ai', 'app.oats.desktop': 'ai', 'app.rye.desktop': 'ai',
  'ai.perplexity.mac': 'ai',
  'claude.exe': 'ai', 'chatgpt.exe': 'ai', 'oats.exe': 'ai', 'rye.exe': 'ai', 'perplexity.exe': 'ai'
}

const BROWSERS = new Set([
  'com.apple.Safari', 'com.google.Chrome', 'com.google.Chrome.canary', 'company.thebrowser.Browser',
  'org.mozilla.firefox', 'com.microsoft.edgemac', 'com.brave.Browser', 'com.operasoftware.Opera',
  'ru.yandex.desktop.yandex-browser', 'app.zen-browser.zen', 'com.vivaldi.Vivaldi',
  // Windows; Yandex Browser's program is plain browser.exe.
  'chrome.exe', 'msedge.exe', 'firefox.exe', 'brave.exe', 'opera.exe', 'browser.exe', 'vivaldi.exe', 'arc.exe',
  'zen.exe', 'chromium.exe'
])

/** Sites by a word in the window title, which browsers end with the site's name. */
const SITES: [string, AppCategory][] = [
  ['Gmail', 'email'], ['Outlook', 'email'], ['Yahoo Mail', 'email'], ['Почта', 'email'], ['Proton Mail', 'email'],
  ['Slack', 'work'], ['Microsoft Teams', 'work'], ['Discord', 'work'],
  ['WhatsApp', 'personal'], ['Telegram', 'personal'], ['Messenger', 'personal'],
  ['ChatGPT', 'ai'], ['Claude', 'ai'], ['Gemini', 'ai'], ['Perplexity', 'ai'], ['DeepSeek', 'ai']
]

const lookup = <T>(table: Record<string, T> | Set<string>, id: string) =>
  table instanceof Set ? table.has(id) || table.has(id.toLowerCase()) : (table[id] ?? table[id.toLowerCase()])

export const isBrowser = (appId: string | null | undefined) => !!appId && !!lookup(BROWSERS, appId)

export function appCategory(appId: string | null | undefined, windowTitle?: string | null): AppCategory {
  if (!appId) return 'other'
  const found = lookup(APPS, appId)
  if (found) return found as AppCategory
  if (!isBrowser(appId) || !windowTitle) return 'other'
  for (const [word, category] of SITES) {
    if (new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(word)}(?![\\p{L}\\p{N}_])`, 'u').test(windowTitle)) return category
  }
  return 'other'
}

// ---- AudioRecorder.swift / GigaAMTranscriber.swift ----

export const SAMPLE_RATE = 16_000

export function rms(samples: Float32Array): number {
  if (!samples.length) return 0
  let sum = 0
  for (const s of samples) sum += s * s
  return Math.sqrt(sum / samples.length)
}

/** Loudest 100 ms window: a better "was anything said" signal than the overall RMS. */
export function peakWindowRMS(samples: Float32Array, window = 1_600): number {
  if (samples.length <= window) return rms(samples)
  let best = 0
  for (let i = 0; i + window <= samples.length; i += window / 2) {
    best = Math.max(best, rms(samples.subarray(i, i + window)))
  }
  return best
}

/** Microphone loudness for the pill, 0…1. */
export function meterLevel(samples: Float32Array): number {
  const db = 20 * Math.log10(Math.max(rms(samples), 1e-6))
  return Math.min(1, Math.max(0, (db + 55) / 45))
}

/** Cuts a long recording into chunks of at most `maxSeconds`, at the quietest moments. */
export function splitAtPauses(samples: Float32Array, maxSeconds: number, rate = SAMPLE_RATE): [number, number][] {
  const maxLength = Math.floor(maxSeconds * rate)
  if (samples.length <= maxLength) return [[0, samples.length]]
  const window = rate / 10
  const ranges: [number, number][] = []
  let start = 0
  while (samples.length - start > maxLength) {
    // Look for a pause in the second half of the allowed length.
    const searchFrom = start + Math.floor(maxLength / 2)
    const searchTo = start + maxLength - window
    let bestCut = searchTo
    let bestEnergy = Infinity
    for (let i = searchFrom; i <= searchTo; i += window / 2) {
      let energy = 0
      for (let j = i; j < i + window; j++) energy += samples[j] * samples[j]
      if (energy < bestEnergy) {
        bestEnergy = energy
        bestCut = i + window / 2
      }
    }
    ranges.push([start, bestCut])
    start = bestCut
  }
  ranges.push([start, samples.length])
  return ranges
}
