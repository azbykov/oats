import { app, utilityProcess, type UtilityProcess } from 'electron'
import { join } from 'node:path'
import type { Prompt } from '../../common/product'
import { product } from '../product'
import { knownPeople, state } from '../silo'
import type { Guard } from './index'
import { LABELS_NOTE, LeakError, restorer } from './labels'
import type { HideRequest, HideResponse, Known } from './worker'

// The main process's side of the anonymizer: who the app knows, and the process that does
// the work (worker.ts). Whatever goes wrong here rejects, and then nothing is sent.
//
// An app that uses it builds worker.ts as out/main/anonymizer.js and ships the name model
// (scripts/fetch-ner.mjs) as resources/ner.

const TIMEOUT_MS = 60_000

const modelFolder = () => (app.isPackaged ? join(process.resourcesPath, 'ner') : join(app.getAppPath(), 'resources', 'ner'))

let child: UtilityProcess | null = null
let nextId = 0
const pending = new Map<number, { resolve: (r: HideResponse) => void; reject: (e: Error) => void }>()

function worker() {
  if (child) return child
  // Not next to __dirname: this file may be in a chunk of its own.
  const proc = utilityProcess.fork(join(app.getAppPath(), 'out', 'main', 'anonymizer.js'), [], { serviceName: `${product.name} Anonymizer` })
  proc.on('message', (msg: HideResponse) => {
    pending.get(msg.id)?.resolve(msg)
    pending.delete(msg.id)
  })
  // It exits by itself when idle, with nothing pending.
  proc.on('exit', (code) => {
    if (child !== proc) return
    child = null
    for (const p of pending.values()) p.reject(new Error(`Nothing was sent: hiding names stopped (exit code ${code}).`))
    pending.clear()
  })
  child = proc
  return proc
}

type Without<T, K extends string> = T extends unknown ? Omit<T, K> : never

function ask(request: Without<HideRequest, 'id'>): Promise<HideResponse> {
  const id = nextId++
  return new Promise<HideResponse>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Nothing was sent: hiding names took too long.'))
      child?.kill()
    }, TIMEOUT_MS)
    const settle =
      <T>(then: (value: T) => void) =>
      (value: T) => {
        clearTimeout(timer)
        then(value)
      }
    pending.set(id, { resolve: settle(resolve), reject: settle(reject) })
    worker().postMessage({ ...request, id } as HideRequest)
  })
}

const unexpected = () => new Error('Nothing was sent: hiding names failed.')

async function about(): Promise<{ model: string } & Known> {
  const { userName, hiddenWords, allowedWords } = state.settings
  return { model: modelFolder(), known: [userName.trim(), ...(await knownPeople())].filter(Boolean), hidden: hiddenWords, allowed: allowedWords }
}

function failed(reply: HideResponse) {
  if (!('error' in reply)) return unexpected()
  return reply.leak ? new LeakError(reply.leak) : new Error(reply.error)
}

export const guard: Guard = {
  /** Hides everyone the app knows, and everyone and everything else it can recognise. */
  async hide(prompt) {
    const reply = await ask({ type: 'hide', prompt, ...(await about()) })
    if (!('prompt' in reply)) throw failed(reply)
    const labels = new Map(reply.labels)
    const system = labels.size ? reply.prompt.system + LABELS_NOTE : reply.prompt.system
    return { prompt: { ...reply.prompt, system }, restorer: restorer(labels) }
  },
  async unsure(text) {
    const reply = await ask({ type: 'unsure', prompt: { system: '', messages: [{ role: 'user', content: text }] }, ...(await about()) })
    if (!('unsure' in reply)) throw failed(reply)
    return reply.unsure
  },
  async forms(words) {
    const reply = await ask({ type: 'forms', words })
    if (!('forms' in reply)) throw failed(reply)
    return reply.forms
  }
}
