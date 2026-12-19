import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { GIGAAM_DIR } from '../common/asr-models'
import { splitAtPauses } from '../common/spelt'
import { loadSherpa, SAMPLE_RATE, type Word } from './common'

// GigaAM v3 (Russian) for the Node sidecar: one recognizer shared by dictation and Russian
// meetings, and the meeting text with word timings. The twin of the Swift sidecar's
// MeetingGigaAM.swift: keep the word and filler rules in step with it.

type SherpaModule = Awaited<ReturnType<typeof loadSherpa>>
export type Recognizer = Awaited<ReturnType<SherpaModule['OfflineRecognizer']['createAsync']>>

async function createRecognizer(modelsDir: string): Promise<Recognizer> {
  const sherpa = await loadSherpa()
  const dir = join(modelsDir, ...GIGAAM_DIR)
  const recognizer = await sherpa.OfflineRecognizer.createAsync({
    featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: join(dir, 'encoder.int8.onnx'),
        decoder: join(dir, 'decoder.onnx'),
        joiner: join(dir, 'joiner.onnx')
      },
      tokens: join(dir, 'tokens.txt'),
      numThreads: Math.max(2, Math.min(6, availableParallelism() - 2)),
      provider: 'cpu',
      modelType: 'nemo_transducer',
      debug: 0
    },
    decodingMethod: 'greedy_search'
  })
  // Warm-up: the first run allocates ONNX Runtime's buffers.
  await decodeChunk(recognizer, new Float32Array(SAMPLE_RATE)).catch(() => {})
  return recognizer
}

type User = 'dictation' | 'meeting'

/** One GigaAM for dictation and meetings, loaded while either needs it: 225 MB, so not twice. */
export class SharedGigaAM {
  private users = new Set<User>()
  private loading: Promise<Recognizer> | null = null
  /** The loaded model, or null. */
  current: Recognizer | null = null
  /** Bumped when the last user leaves, so a load that finishes after that is dropped. */
  private generation = 0

  constructor(private modelsDir: string) {}

  need(user: User): Promise<Recognizer> {
    this.users.add(user)
    if (this.current) return Promise.resolve(this.current)
    if (!this.loading) {
      const generation = this.generation
      this.loading = createRecognizer(this.modelsDir).then(
        (recognizer) => {
          if (generation !== this.generation) throw new Error('GigaAM is no longer needed')
          this.current = recognizer
          this.loading = null
          return recognizer
        },
        (err: unknown) => {
          if (generation === this.generation) this.loading = null
          throw err
        }
      )
    }
    return this.loading
  }

  release(user: User) {
    this.users.delete(user)
    if (this.users.size) return
    this.generation++
    this.loading = null
    this.current = null // sherpa-onnx frees it when collected
  }
}

const pad = (input: Float32Array, tail: number) => {
  const out = new Float32Array(input.length + tail)
  out.set(input)
  return out
}

async function decodeChunk(recognizer: Recognizer, samples: Float32Array) {
  const stream = recognizer.createStream()
  // A short tail of silence keeps the last word from being cut.
  stream.acceptWaveform({ samples: pad(samples, 4_800), sampleRate: SAMPLE_RATE })
  return recognizer.decodeAsync(stream)
}

/** The text of a clip; GigaAM is trained on short utterances, so longer clips are cut at pauses. */
export async function gigaamText(recognizer: Recognizer, samples: Float32Array): Promise<string> {
  const parts: string[] = []
  for (const [from, to] of splitAtPauses(samples, 20)) {
    const { text } = await decodeChunk(recognizer, samples.subarray(from, to))
    if (text?.trim()) parts.push(text.trim())
  }
  return parts.join(' ')
}

export interface TimedToken {
  text: string
  /** Seconds from the start of the clip. */
  start: number
}

/** The recognised tokens with their start times. A token that begins a word starts with a space. */
export async function gigaamTokens(recognizer: Recognizer, samples: Float32Array): Promise<TimedToken[]> {
  const tokens: TimedToken[] = []
  for (const [from, to] of splitAtPauses(samples, 20)) {
    const r = await decodeChunk(recognizer, samples.subarray(from, to))
    const names = r.tokens ?? []
    const seconds = (to - from) / SAMPLE_RATE
    names.forEach((text, i) => {
      // Without timestamps, spread the tokens evenly: rough, but never out of order.
      const start = r.timestamps?.[i] ?? (seconds * i) / Math.max(1, names.length)
      tokens.push({ text, start: Math.min(start, seconds) + from / SAMPLE_RATE })
    })
  }
  return tokens
}

export interface TimedWord {
  text: string
  start: number
  end: number
}

/** Hesitations to drop. "Угу" and "ага" stay: they mean "yes". */
export const FILLERS = new Set([
  'э', 'ээ', 'эээ', 'ээээ', 'э-э', 'э-э-э', 'эм', 'эмм', 'м', 'мм', 'ммм', 'мммм', 'м-м', 'м-м-м',
  'хм', 'хмм', 'гм', 'а-а', 'а-а-а'
])

/**
 * Joins tokens into words: a token starting with a space begins a word, anything else (the rest
 * of the word, punctuation) is glued to the word before. A word ends where the next one starts;
 * the last one shortly after its last token, within `end` (seconds).
 */
export function tokensToWords(tokens: TimedToken[], end: number): TimedWord[] {
  const words: TimedWord[] = []
  let lastTokenStart = 0
  for (const token of tokens) {
    if (!token.text) continue
    lastTokenStart = token.start
    if (token.text.startsWith(' ') || !words.length) words.push({ text: token.text.trim(), start: token.start, end: token.start })
    else words[words.length - 1].text += token.text
  }
  const out = words.filter((w) => w.text)
  out.forEach((w, i) => {
    w.end = i + 1 < out.length ? out[i + 1].start : Math.min(end, Math.max(w.start, lastTokenStart) + 0.4)
  })
  return out
}

const normalized = (word: string) =>
  word
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

const endsSentence = (text: string) => !text || /[.?!…]$/.test(text)

/**
 * Drops hesitations and keeps the sentence right: "Дальше, э-э, имущество" → "Дальше, имущество";
 * "Э-э, есть" → "Есть"; "указывает, э-э." → "указывает.".
 */
export function dropFillers(words: TimedWord[]): TimedWord[] {
  const out: TimedWord[] = []
  let capitalizeNext = false
  for (const word of words) {
    if (FILLERS.has(normalized(word.text))) {
      const last = word.text.at(-1) ?? ''
      const sentenceStart = out.length ? endsSentence(out[out.length - 1].text) : true
      if ('.?!…'.includes(last) && out.length) {
        // The filler ended the sentence: its full stop goes to the word before.
        let previous = out[out.length - 1].text.replace(/[,;:]+$/, '')
        if (!/[.?!…]$/.test(previous)) previous += last
        out[out.length - 1] = { ...out[out.length - 1], text: previous }
      } else if (sentenceStart && word.text[0] !== word.text[0].toLowerCase()) {
        capitalizeNext = true
      }
      continue
    }
    if (capitalizeNext) {
      out.push({ ...word, text: word.text[0].toUpperCase() + word.text.slice(1) })
      capitalizeNext = false
    } else {
      out.push(word)
    }
  }
  return out
}

/** A meeting utterance through GigaAM: its text and, when asked, its words in ms from `offsetMs`. */
export async function gigaamMeeting(
  recognizer: Recognizer,
  audio: Float32Array,
  offsetMs: number,
  wantWords: boolean
): Promise<{ text: string | null; words?: Word[] }> {
  const tokens = await gigaamTokens(recognizer, audio)
  const words = dropFillers(tokensToWords(tokens, audio.length / SAMPLE_RATE))
  const text = words.map((w) => w.text).join(' ')
  if (!/\p{L}/u.test(text)) return { text: null }
  if (!wantWords) return { text }
  // A leading space marks a new word, as whisper.cpp's words do (transcribe.ts joins them as they are).
  return {
    text,
    words: words.map((w) => ({ w: ` ${w.text}`, s: offsetMs + Math.round(w.start * 1000), e: offsetMs + Math.round(w.end * 1000) }))
  }
}
