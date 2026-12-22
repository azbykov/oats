import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Prompt } from '../../common/product'
import { hide, isName, LeakError, loadNer, personOf, type Ner, type Person } from './index'
import { allowedForms, hiddenWord, shownForms, unsureWords } from './words'

// The anonymizer's own process (an Electron utility process started by guard.ts): a long
// chat takes it half a second, which would freeze the app's menus and windows in the main
// one. It exits when idle, since the name model takes over 100 MB once loaded.

/** Who and what the app knows about, besides what is found in the text itself. */
export interface Known {
  /** People the app has names for, as they are written there. */
  known: string[]
  /** Words the user wants hidden always, and words they said are no names. */
  hidden: string[]
  allowed: string[]
}

export type HideRequest = { id: number } & (
  | ({ type: 'hide' | 'unsure'; /** Folder with ner.tar and navec.tar. */ model: string; prompt: Prompt } & Known)
  | { type: 'forms'; words: string[] }
)
export type HideResponse = { id: number } & (
  | { prompt: Prompt; labels: [label: string, value: string][] }
  | { unsure: string[] }
  | { forms: string[][] }
  /** `leak`: the word that could not be hidden. */
  | { error: string; leak?: string }
)

const IDLE_MS = 2 * 60_000

let ner: Ner | undefined
let idle: NodeJS.Timeout | undefined
const cached = (make: (name: string) => Person) => {
  const made = new Map<string, Person>()
  return (name: string) => {
    let p = made.get(name)
    if (!p) made.set(name, (p = make(name)))
    return p
  }
}
const person = cached(personOf)
const word = cached(hiddenWord)

function answer(request: HideRequest): HideResponse {
  const { id } = request
  try {
    if (request.type === 'forms') return { id, forms: request.words.map(shownForms) }
    const { model, prompt, known, hidden, allowed } = request
    ner ??= loadNer(readFileSync(join(model, 'ner.tar')), readFileSync(join(model, 'navec.tar')))
    const no = allowedForms(allowed)
    const out = hide(prompt, [...[...new Set(known)].filter(isName).map(person), ...hidden.map(word)], ner, no)
    if (request.type === 'unsure') return { id, unsure: unsureWords(out.prompt.messages.map((m) => m.content).join('\n'), no) }
    return { id, prompt: out.prompt, labels: [...out.labels] }
  } catch (err) {
    if (err instanceof LeakError) return { id, error: err.message, leak: err.found }
    const missing = (err as NodeJS.ErrnoException).code === 'ENOENT'
    return { id, error: missing ? 'Nothing was sent: the name model is missing, so names can’t be hidden. Reinstall the app.' : err instanceof Error ? err.message : String(err) }
  }
}

process.parentPort.on('message', ({ data }: { data: HideRequest }) => {
  clearTimeout(idle)
  process.parentPort.postMessage(answer(data))
  idle = setTimeout(() => process.exit(0), IDLE_MS)
})
