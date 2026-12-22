import { gunzipSync } from 'node:zlib'
import { shapeOf, tokenize } from './tokenize'

// Slovnet NER (github.com/natasha/slovnet, MIT): finds people, places and organisations in
// Russian text. A small network, three convolutions and a CRF over Navec word vectors
// (github.com/natasha/navec, MIT), so it runs here in plain JavaScript, on any computer. The
// two model files are read as published: slovnet_ner_news_v1.tar and
// navec_news_v1_1B_250K_300d_100q.tar.

export type SpanType = 'PER' | 'LOC' | 'ORG'
export interface Span {
  start: number
  end: number
  type: SpanType
}
export interface Ner {
  spans(text: string): Span[]
}

function untar(tar: Buffer) {
  const files = new Map<string, Buffer>()
  for (let at = 0; at + 512 <= tar.length && tar[at]; ) {
    const field = (from: number, size: number) => tar.toString('latin1', at + from, at + from + size).split('\0')[0].trim()
    const size = parseInt(field(124, 12), 8)
    files.set(field(0, 100), tar.subarray(at + 512, at + 512 + size))
    at += 512 + Math.ceil(size / 512) * 512
  }
  return (name: string) => {
    const file = files.get(name)
    if (!file) throw new Error(`The name model has no ${name}.`)
    return file
  }
}

/** Copied, since a view of floats must start at a multiple of four. */
const floats = (b: Buffer) => new Float32Array(new Uint8Array(b).buffer)

const KERNEL = 3
/** Convolution, ReLU and batch normalisation, laid out for skipping the zeros ReLU leaves. */
interface Layer {
  inputs: number
  filters: number
  /** [kernel position][input][filter] */
  weight: Float32Array
  bias: Float32Array
  scale: Float32Array
  shift: Float32Array
}

function layerOf(read: (id: number) => Float32Array, first: number, inputs: number, filters: number): Layer {
  const raw = read(first)
  const weight = new Float32Array(raw.length)
  for (let f = 0; f < filters; f++)
    for (let i = 0; i < inputs; i++)
      for (let k = 0; k < KERNEL; k++) weight[(k * inputs + i) * filters + f] = raw[(f * inputs + i) * KERNEL + k]
  const [bias, w, b, mean, std] = [1, 2, 3, 4, 5].map((n) => read(first + n))
  return { inputs, filters, weight, bias, scale: w.map((x, i) => x / std[i]), shift: b.map((x, i) => x - (mean[i] / std[i]) * w[i]) }
}

/** What one input vector adds to the outputs at the three positions around it. */
function spread(layer: Layer, value: (i: number) => number) {
  const { inputs, filters, weight } = layer
  const out = new Float32Array(KERNEL * filters)
  for (let k = 0; k < KERNEL; k++)
    for (let i = 0; i < inputs; i++) {
      const v = value(i)
      const from = (k * inputs + i) * filters
      if (v) for (let f = 0; f < filters; f++) out[k * filters + f] += v * weight[from + f]
    }
  return out
}

export function loadNer(slovnet: Buffer, navec: Buffer): Ner {
  const file = untar(slovnet)
  const lines = (name: string) => gunzipSync(file(`vocabs/${name}.gz`)).toString('utf8').split('\n')
  const index = (items: string[]) => new Map(items.map((w, i) => [w, i]))
  const words = index(lines('word'))
  const shapes = index(lines('shape'))
  const tags = lines('tag')
  const array = (id: number) => floats(file(`arrays/${id}.bin`))

  // Word vectors, cut in 100 pieces of 3 numbers, each piece one of 256 kept in `codes`.
  const pq = untar(navec)('pq.bin')
  const [vectors, dim, pieces, centroids] = [0, 4, 8, 12].map((o) => pq.readUInt32LE(o))
  const pieceIds = pq.subarray(16, 16 + vectors * pieces)
  const codes = floats(pq.subarray(16 + vectors * pieces))
  const chunk = dim / pieces
  const shapeWeight = array(0)
  const shapeDim = shapeWeight.length / shapes.size
  if (words.size !== vectors) throw new Error('The name model and its word vectors do not match.')

  const layers = [layerOf(array, 1, dim + shapeDim, 256), layerOf(array, 7, 256, 128), layerOf(array, 13, 128, 64)]
  // Batch normalisation moves the zeros too; that part is the same for every word.
  const shifts = layers.slice(1).map((layer, n) => spread(layer, (i) => layers[n].shift[i]))
  const proj = array(19)
  const projBias = array(20)
  const transitions = array(21)
  const T = tags.length

  const first = layers[0]
  const cache = new Map<number, Float32Array>()
  const wordSpread = (word: string) => {
    const w = words.get(word.toLowerCase()) ?? words.get('<unk>')!
    const s = shapes.get(shapeOf(word)) ?? shapes.get('OTHER')!
    const key = w * shapes.size + s
    let v = cache.get(key)
    if (!v) {
      v = spread(first, (i) =>
        i < dim
          ? codes[(((i / chunk) | 0) * centroids + pieceIds[w * pieces + ((i / chunk) | 0)]) * chunk + (i % chunk)]
          : shapeWeight[s * shapeDim + i - dim]
      )
      if (cache.size > 20_000) cache.clear()
      cache.set(key, v)
    }
    return v
  }

  /** Adds what input `t` gives to positions t-1, t and t+1. */
  const place = (out: Float32Array, filters: number, n: number, t: number, part: Float32Array) => {
    for (let k = 0; k < KERNEL; k++) {
      const to = t + 1 - k
      if (to < 0 || to >= n) continue
      const o = to * filters
      const p = k * filters
      for (let f = 0; f < filters; f++) out[o + f] += part[p + f]
    }
  }

  function emissions(tokens: string[]) {
    const n = tokens.length
    let x = new Float32Array(n * first.filters)
    for (let t = 0; t < n; t++) {
      for (let f = 0; f < first.filters; f++) x[t * first.filters + f] += first.bias[f]
      place(x, first.filters, n, t, wordSpread(tokens[t]))
    }
    for (let l = 1; l < layers.length; l++) {
      const { inputs, filters, weight, bias } = layers[l]
      const { scale } = layers[l - 1]
      const out = new Float32Array(n * filters)
      for (let t = 0; t < n; t++) {
        for (let f = 0; f < filters; f++) out[t * filters + f] += bias[f]
        place(out, filters, n, t, shifts[l - 1])
        for (let i = 0; i < inputs; i++) {
          const v = x[t * inputs + i]
          if (v <= 0) continue
          const scaled = v * scale[i]
          for (let k = 0; k < KERNEL; k++) {
            const to = t + 1 - k
            if (to < 0 || to >= n) continue
            const o = to * filters
            const from = (k * inputs + i) * filters
            for (let f = 0; f < filters; f++) out[o + f] += scaled * weight[from + f]
          }
        }
      }
      x = out
    }
    const { filters, scale, shift } = layers[2]
    const scores = new Float32Array(n * T)
    for (let t = 0; t < n; t++)
      for (let tag = 0; tag < T; tag++) {
        let sum = projBias[tag]
        for (let f = 0; f < filters; f++) sum += (Math.max(x[t * filters + f], 0) * scale[f] + shift[f]) * proj[f * T + tag]
        scores[t * T + tag] = sum
      }
    return scores
  }

  /** The likeliest sequence of tags (Viterbi). */
  function decode(scores: Float32Array, n: number) {
    let best = Array.from(scores.subarray(0, T))
    const back = new Uint8Array(n * T)
    for (let t = 1; t < n; t++) {
      const next = new Array<number>(T)
      for (let to = 0; to < T; to++) {
        let from = 0
        for (let i = 1; i < T; i++) if (best[i] + transitions[i * T + to] > best[from] + transitions[from * T + to]) from = i
        next[to] = best[from] + transitions[from * T + to] + scores[t * T + to]
        back[t * T + to] = from
      }
      best = next
    }
    const path = new Array<number>(n)
    path[n - 1] = best.indexOf(Math.max(...best))
    for (let t = n - 1; t > 0; t--) path[t - 1] = back[t * T + path[t]]
    return path
  }

  return {
    spans(text) {
      const tokens = tokenize(text)
      if (!tokens.length) return []
      const out: Span[] = []
      let open: Span | undefined
      decode(emissions(tokens.map((t) => t.text)), tokens.length).forEach((id, i) => {
        const [part, type] = tags[id].split('-') as [string, SpanType | undefined]
        if (part === 'B') out.push((open = { start: tokens[i].start, end: tokens[i].end, type: type! }))
        else if (part === 'I' && open) open.end = tokens[i].end
        else open = undefined
      })
      return out
    }
  }
}
