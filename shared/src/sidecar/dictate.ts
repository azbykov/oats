import { createHash } from 'node:crypto'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import type { WhisperContext } from '@fugood/whisper.node'
import { ASR_MODELS, GGML_DIR } from '../common/asr-models'
import { splitAtPauses, SAMPLE_RATE } from '../common/spelt'
import {
  CLIError,
  download,
  emit,
  floatToInt16,
  loadSherpa,
  loadWhisper,
  readWav,
  releaseWhisper,
  requireFlag
} from './common'

// Dictation's recognition in the Node sidecar (Windows): the twin of what SpeltCore does
// inside the Swift `listen` (native/audio/Sources/OatsAudio/Dictate.swift), minus the keys,
// the microphone and typing, which Oats does itself on Windows (main/dictation-win.ts).
// Russian goes to GigaAM through sherpa-onnx on the CPU; English to the Whisper model
// `listen` already holds for meetings, ahead of the meeting's queue; "auto" asks Whisper
// base which of the two it is.
//
// stdin  — control frame (kind 4), JSON: {type: "dictation", enabled, language, russianEngine}
//          dictation audio (kind 5): [id u32 LE][16 kHz mono Float32 LE samples]
//          self test (kind 4): {type: "dictation-file", path, language?}
// stdout — {type: "dictation-status", status: off | loading | ready | missing | error, missing?, message?, accessibility}
//          {type: "dictation-result", id, text, language, engine, ms} or {type: "dictation-result", id, error}
//          (id is null for the self test)

/** GigaAM v3 with punctuation: the same files, place and checksums as SpeltCore's ModelManager. */
const GIGAAM_BASE =
  'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-transducer-punct-giga-am-v3-russian-2025-12-16/resolve/a6039be7cee829a9044a69ac0ebaf1c191217c97/'
const GIGAAM_DIR = join('sherpa', 'gigaam-v3-ru')
const GIGAAM_FILES = [
  { name: 'tokens.txt', sha256: '39abae20e692998290c574e606f11a9edef2902a1995463fcff63d1490cf22b7', bytes: 13_354 },
  { name: 'decoder.onnx', sha256: '38fc7475443ea2a26f63211ca350f73ac50fff824ab7a3876ee2bd610c53bbc4', bytes: 4_600_132 },
  { name: 'joiner.onnx', sha256: '602ff7017a93311aad34df1437c8d7f49911353c13d6eae7a6ee7b041339465c', bytes: 2_712_896 },
  { name: 'encoder.int8.onnx', sha256: '369f35a71bf288d3b8e0391fabd8dba5f2314088d440bca474056b7b4b6e66bf', bytes: 224_570_820 }
]

/** The language detector: whisper.cpp's base, which Settings → Transcription lists too. */
const DETECTOR = ASR_MODELS.whispercpp.find((m) => m.id === 'ggml-base-q5_1')!
const detectorPath = (modelsDir: string) => join(modelsDir, GGML_DIR, `${DETECTOR.id}.bin`)

const size = (path: string) => {
  try {
    return statSync(path).size
  } catch {
    return -1
  }
}

function missingModels(modelsDir: string): string[] {
  const missing: string[] = []
  if (GIGAAM_FILES.some((f) => size(join(modelsDir, GIGAAM_DIR, f.name)) !== f.bytes)) missing.push('gigaam')
  if (!existsSync(detectorPath(modelsDir))) missing.push('whisper-base')
  return missing
}

/** Trailing silence helps Whisper finish the last word; it drops clips under a second. */
function padded(input: Float32Array, tail: number, min: number) {
  const out = new Float32Array(Math.max(input.length + tail, min))
  out.set(input)
  return out
}

export interface DictationConfig {
  enabled: boolean
  language?: 'auto' | 'ru' | 'en'
  russianEngine?: 'gigaam' | 'whisper'
}

/** Runs a dictation through the meeting's Whisper, ahead of its queue; resolves with the text. */
export type SharedWhisper = (samples: Float32Array, language: 'ru' | 'en') => Promise<string>

type SherpaModule = Awaited<ReturnType<typeof loadSherpa>>
type Recognizer = Awaited<ReturnType<SherpaModule['OfflineRecognizer']['createAsync']>>

export class Dictation {
  private config: DictationConfig = { enabled: false }
  private gigaam: Recognizer | null = null
  private detector: WhisperContext | null = null
  private loading: Promise<void> | null = null
  /** Bumped by every configure, so a load that finished too late is thrown away. */
  private generation = 0
  /** One dictation at a time, as SpeltCore's queue: a whisper.cpp context can't run two at once. */
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private modelsDir: string,
    private whisper: SharedWhisper
  ) {}

  private status(status: string, extra: Record<string, unknown> = {}) {
    // Windows asks no permission for the keys or typing.
    emit({ type: 'dictation-status', status, accessibility: true, ...extra })
  }

  configure(config: DictationConfig) {
    this.config = config
    const generation = ++this.generation
    if (!config.enabled) {
      this.unload()
      this.status('off')
      return
    }
    const missing = missingModels(this.modelsDir)
    if (missing.length) return this.status('missing', { missing })
    if (this.gigaam && this.detector) return this.status('ready')
    this.status('loading')
    this.loading ??= this.load().finally(() => (this.loading = null))
    this.loading.then(
      () => generation === this.generation && this.status('ready'),
      (err: Error) => generation === this.generation && this.status('error', { message: err.message })
    )
  }

  private async load() {
    const sherpa = await loadSherpa()
    const dir = join(this.modelsDir, GIGAAM_DIR)
    const [gigaam, detector] = await Promise.all([
      this.gigaam ??
        sherpa.OfflineRecognizer.createAsync({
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
        }),
      this.detector ?? loadWhisper(detectorPath(this.modelsDir))
    ])
    this.gigaam = gigaam
    this.detector = detector
    // Warm-up: the first run allocates ONNX Runtime's buffers.
    await this.decodeGigaAM(new Float32Array(SAMPLE_RATE)).catch(() => {})
    if (!this.config.enabled) this.unload()
  }

  private unload() {
    this.gigaam = null // sherpa-onnx frees it when collected
    if (this.detector) releaseWhisper(this.detector).catch(() => {})
    this.detector = null
  }

  /** "en" or "ru": the language Whisper base hears in the first seconds. */
  private async detect(samples: Float32Array): Promise<'ru' | 'en'> {
    if (!this.detector) throw new Error('dictation is not ready')
    // The language is decided from the start; a shorter clip decodes faster.
    const head = padded(samples.subarray(0, 8 * SAMPLE_RATE), 3_200, 17_600)
    const res = await this.detector.transcribeData(floatToInt16(head).buffer as ArrayBuffer, {
      language: 'auto',
      temperature: 0
    }).promise
    // Short Russian is often heard as Ukrainian, Serbian…: only a clear English counts as English.
    return res.language === 'en' ? 'en' : 'ru'
  }

  private async decodeGigaAM(samples: Float32Array): Promise<string> {
    const gigaam = this.gigaam
    if (!gigaam) throw new Error('dictation is not ready')
    const parts: string[] = []
    // GigaAM is trained on short utterances; longer clips are cut at pauses.
    for (const [from, to] of splitAtPauses(samples, 20)) {
      const stream = gigaam.createStream()
      // A short tail of silence keeps the last word from being cut.
      stream.acceptWaveform({ samples: padded(samples.subarray(from, to), 4_800, 0), sampleRate: SAMPLE_RATE })
      const { text } = await gigaam.decodeAsync(stream)
      if (text?.trim()) parts.push(text.trim())
    }
    return parts.join(' ')
  }

  recognise(samples: Float32Array, language = this.config.language ?? 'auto') {
    const run = this.queue.then(() => this.recogniseNow(samples, language))
    this.queue = run.catch(() => {})
    return run
  }

  private async recogniseNow(samples: Float32Array, language: NonNullable<DictationConfig['language']>) {
    const started = Date.now()
    if (this.loading) await this.loading
    const resolved = language === 'auto' ? await this.detect(samples) : language
    const gigaam = resolved === 'ru' && (this.config.russianEngine ?? 'gigaam') === 'gigaam'
    const text = gigaam ? await this.decodeGigaAM(samples) : await this.whisper(padded(samples, 3_200, 17_600), resolved)
    return { text, language: resolved, engine: gigaam ? 'gigaam' : 'whisper', ms: Date.now() - started }
  }

  /** A dictation's audio from Oats: recognise it and send the text back under its id. */
  transcribe(id: number | null, samples: Float32Array, language?: DictationConfig['language']) {
    this.recognise(samples, language).then(
      (result) => emit({ type: 'dictation-result', id, ...result }),
      (err: Error) => emit({ type: 'dictation-result', id, error: err.message })
    )
  }

  /** Self test: recognises a WAV file the way a dictation would be. */
  async transcribeFile(path: string, language?: DictationConfig['language']) {
    try {
      this.transcribe(null, await readWav(path), language)
    } catch (err) {
      emit({ type: 'dictation-result', id: null, error: err instanceof Error ? err.message : String(err) })
    }
  }
}

async function sha256(path: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

//   oats-audio prepare-dictation --models-dir <dir>
//     stdout — {type: "progress", stage: "download", fraction} … {type: "ready"}
// Downloads what dictation needs besides the meeting model: GigaAM (checked against its
// SHA-256) and Whisper base for telling Russian from English.
export async function runPrepareDictation(f: Record<string, string>) {
  const modelsDir = requireFlag(f, 'models-dir')
  const detectorBytes = 60_000_000
  const todo = GIGAAM_FILES.filter((file) => size(join(modelsDir, GIGAAM_DIR, file.name)) !== file.bytes)
  const total = todo.reduce((n, file) => n + file.bytes, 0) + (existsSync(detectorPath(modelsDir)) ? 0 : detectorBytes)
  let done = 0
  let last = -1
  const progress = (bytes: number) => {
    const pct = total ? Math.floor(((done + bytes) / total) * 100) : 100
    if (pct === last) return
    last = pct
    emit({ type: 'progress', stage: 'download', fraction: pct / 100 })
  }

  if (!existsSync(detectorPath(modelsDir))) {
    await download(DETECTOR.url!, detectorPath(modelsDir), (fraction) => progress(fraction * detectorBytes))
    done += detectorBytes
  }
  for (const file of todo) {
    const path = join(modelsDir, GIGAAM_DIR, file.name)
    await download(GIGAAM_BASE + file.name, path, (fraction) => progress(fraction * file.bytes))
    if ((await sha256(path)) !== file.sha256) {
      await rm(path, { force: true })
      throw new CLIError(`${file.name} is damaged (checksum mismatch); try again`)
    }
    done += file.bytes
  }
  emit({ type: 'ready' })
}
