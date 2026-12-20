// Local Whisper models per audio engine. The Swift sidecar (Apple Silicon) runs
// WhisperKit's CoreML builds; the cross-platform Node sidecar (Windows, Intel
// Macs) runs whisper.cpp's ggml builds. Shared by the main process (Settings
// list, "is it downloaded?") and the Node sidecar (where to download from).

export type AudioEngine = 'whisperkit' | 'whispercpp'

export interface AsrModel {
  id: string
  label: string
  size: string
  /** whisper.cpp only: download URL of the single ggml file. */
  url?: string
}

const GGML = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main'

export const ASR_MODELS: Record<AudioEngine, AsrModel[]> = {
  whisperkit: [
    { id: 'openai_whisper-large-v3-v20240930_turbo_632MB', label: 'Whisper large-v3 turbo', size: '632 MB' },
    { id: 'openai_whisper-small_216MB', label: 'Whisper small', size: '216 MB' },
    { id: 'openai_whisper-base', label: 'Whisper base', size: '145 MB' }
  ],
  whispercpp: [
    {
      id: 'ggml-large-v3-turbo-q5_0',
      label: 'Whisper large-v3 turbo',
      size: '574 MB',
      url: `${GGML}/ggml-large-v3-turbo-q5_0.bin`
    },
    { id: 'ggml-small-q5_1', label: 'Whisper small', size: '190 MB', url: `${GGML}/ggml-small-q5_1.bin` },
    { id: 'ggml-base-q5_1', label: 'Whisper base', size: '60 MB', url: `${GGML}/ggml-base-q5_1.bin` }
  ]
}

/**
 * Preselected model. whisper.cpp runs on whatever CPU or GPU the PC has, so it
 * starts with small, which keeps up live everywhere; large-v3 turbo is one click away.
 */
export const DEFAULT_MODEL: Record<AudioEngine, string> = {
  whisperkit: 'openai_whisper-large-v3-v20240930_turbo_632MB',
  whispercpp: 'ggml-small-q5_1'
}

/** whisper.cpp models are stored as <models dir>/ggml/<id>.bin. */
export const GGML_DIR = 'ggml'

/**
 * GigaAM v3 with punctuation, for Russian dictation and Russian meetings: the same files, place
 * and checksums as SpeltCore's ModelManager, so Swift and Node share one download.
 */
export const GIGAAM_BASE =
  'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-transducer-punct-giga-am-v3-russian-2025-12-16/resolve/a6039be7cee829a9044a69ac0ebaf1c191217c97/'
/** Under the models dir. */
export const GIGAAM_DIR = ['sherpa', 'gigaam-v3-ru'] as const
export const GIGAAM_FILES = [
  { name: 'tokens.txt', sha256: '39abae20e692998290c574e606f11a9edef2902a1995463fcff63d1490cf22b7', bytes: 13_354 },
  { name: 'decoder.onnx', sha256: '38fc7475443ea2a26f63211ca350f73ac50fff824ab7a3876ee2bd610c53bbc4', bytes: 4_600_132 },
  { name: 'joiner.onnx', sha256: '602ff7017a93311aad34df1437c8d7f49911353c13d6eae7a6ee7b041339465c', bytes: 2_712_896 },
  { name: 'encoder.int8.onnx', sha256: '369f35a71bf288d3b8e0391fabd8dba5f2314088d440bca474056b7b4b6e66bf', bytes: 224_570_820 }
]
export const GIGAAM_SIZE = '232 MB'
