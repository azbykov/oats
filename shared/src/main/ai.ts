import Anthropic from '@anthropic-ai/sdk'
import OpenAI from 'openai'
import { randomUUID } from 'node:crypto'
import { parseVerdict } from '../common/classify'
import type { Prompt } from '../common/product'
import type { AiStreamEvent, ChatMessage, ChatRequest, EnhanceRequest, FolderRequest, FolderVerdict, SentRequest, Settings } from '../common/types'
import { runCli } from './ai-cli'
import { LeakError, type Restorer } from './anonymizer/labels'
import { product } from './product'

// Notes and chat run on Claude (Anthropic API), OpenAI, or the user's Claude Code / Codex CLI,
// per Settings → AI. What is asked of the model is the app's own (Product.prompts); every
// request goes out through run(), where the app's guard, if it has one, hides names and contacts
// (Product.guard, set by the app's entry).

type Emit = (event: AiStreamEvent) => void

const controllers = new Map<string, AbortController>()

/** The last request that went out with names hidden, to show the user what was sent. Never saved. */
let last: SentRequest | null = null
export const lastSent = () => last

export async function enhance(id: string, settings: Settings, req: EnhanceRequest, emit: Emit) {
  await run(id, settings, product.prompts.enhance(req, settings), emit)
}

export async function chat(id: string, settings: Settings, req: ChatRequest, emit: Emit) {
  await run(id, settings, product.prompts.chat(req, settings), emit)
}

/** Which folder a meeting belongs in; null when the app doesn't ask (no `folders` prompt) or the reply can't be read. */
export async function classify(settings: Settings, req: FolderRequest): Promise<FolderVerdict | null> {
  if (!product.prompts.folders) return null
  const prompt = product.prompts.folders(req, settings)
  const text = await new Promise<string>((resolve, reject) =>
    run(`classify-${randomUUID()}`, settings, prompt, (e) => {
      if (e.type === 'done') resolve(e.text)
      else if (e.type === 'error') reject(new Error(e.message))
    })
  )
  return parseVerdict(text, req.folders.map((f) => f.id))
}

async function run(id: string, settings: Settings, prompt: Prompt, emit: Emit) {
  const controller = new AbortController()
  controllers.set(id, controller)
  const out = { text: '' }
  const show = (text: string) => {
    if (!text) return
    out.text += text
    emit({ type: 'delta', text })
  }
  let restorer: Restorer | undefined
  const push = (delta: string) => show(restorer ? restorer.push(delta) : delta)
  try {
    const { signal } = controller
    const guarded = await product.guard?.hide(prompt)
    restorer = guarded?.restorer
    // Stopped while names were being looked for: nothing has gone out yet, and nothing should.
    signal.throwIfAborted()
    const { system, messages } = guarded?.prompt ?? prompt
    // Called when the request is on its way out, past everything that could still stop it.
    const sending = () => {
      if (guarded) last = { at: new Date().toISOString(), to: settings.aiProvider, system, messages }
    }
    if (settings.aiProvider === 'openai') await runOpenAI(settings, system, messages, signal, push, sending)
    else if (settings.aiProvider === 'claude-cli') await runCli('claude', settings, system, messages, signal, push, sending, !!guarded)
    else if (settings.aiProvider === 'codex-cli') await runCli('codex', settings, system, messages, signal, push, sending, !!guarded)
    else await runAnthropic(settings, system, messages, signal, push, sending)
    show(restorer?.end() ?? '')
    emit({ type: 'done', text: out.text })
  } catch (err) {
    show(restorer?.end() ?? '')
    if (controller.signal.aborted) emit({ type: 'done', text: out.text })
    else emit({ type: 'error', message: describeError(err), ...(err instanceof LeakError && { word: err.found }) })
  } finally {
    controllers.delete(id)
  }
}

function describeError(err: unknown) {
  if (err instanceof Anthropic.AuthenticationError) return 'Invalid Anthropic API key. Check Settings → AI.'
  if (err instanceof Anthropic.RateLimitError) return 'Rate limited by the Anthropic API. Try again in a moment.'
  if (err instanceof Anthropic.APIError) return err.message
  if (err instanceof OpenAI.AuthenticationError) return 'Invalid OpenAI API key. Check Settings → AI.'
  if (err instanceof OpenAI.RateLimitError) return 'Rate limited by the OpenAI API. Try again in a moment.'
  if (err instanceof OpenAI.NotFoundError) return 'This OpenAI model is not available for your key. Pick another in Settings → AI.'
  if (err instanceof OpenAI.APIError) return err.message
  return err instanceof Error ? err.message : String(err)
}

async function runAnthropic(
  { anthropicApiKey, model }: Settings,
  system: string,
  messages: ChatMessage[],
  signal: AbortSignal,
  push: (delta: string) => void,
  sending: () => void
) {
  if (!anthropicApiKey) throw new Error('Add your Anthropic API key in Settings → AI.')
  const client = new Anthropic({ apiKey: anthropicApiKey })
  sending()
  let text = ''
  const stream = client.beta.messages.stream(
    {
      model,
      max_tokens: 64000,
      output_config: { effort: 'medium' },
      // On a safety decline, the API re-runs the request on a fallback model.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system,
      messages: messages.map((m) => ({ role: m.role, content: m.content }))
    },
    { signal }
  )
  for await (const event of stream) {
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      text += event.delta.text
      push(event.delta.text)
    }
  }
  const final = await stream.finalMessage()
  if (final.stop_reason === 'refusal' && !text) throw new Error('The model declined this request.')
}

async function runOpenAI(
  { openaiApiKey, openaiModel }: Settings,
  system: string,
  messages: ChatMessage[],
  signal: AbortSignal,
  push: (delta: string) => void,
  sending: () => void
) {
  if (!openaiApiKey) throw new Error('Add your OpenAI API key in Settings → AI.')
  const client = new OpenAI({ apiKey: openaiApiKey })
  sending()
  const stream = await client.chat.completions.create(
    {
      model: openaiModel,
      stream: true,
      messages: [
        { role: 'developer', content: system },
        ...messages.map((m) => ({ role: m.role, content: m.content }))
      ]
    },
    { signal }
  )
  let text = ''
  for await (const chunk of stream) {
    const choice = chunk.choices[0]
    const delta = choice?.delta?.content
    if (delta) {
      text += delta
      push(delta)
    }
    if (choice?.finish_reason === 'content_filter' && !text) throw new Error('The model declined this request.')
  }
}

/** Chat-capable models available to this OpenAI key, newest first. */
export async function listOpenAIModels(apiKey: string): Promise<string[]> {
  if (!apiKey) return []
  const client = new OpenAI({ apiKey })
  const ids: { id: string; created: number }[] = []
  for await (const m of client.models.list()) ids.push({ id: m.id, created: m.created })
  return ids
    .filter(({ id }) => /^(gpt-|o\d|chatgpt-)/.test(id) && !/(audio|realtime|transcribe|tts|image|search|embedding)/.test(id))
    .sort((a, b) => b.created - a.created)
    .map(({ id }) => id)
}

export function abort(id: string) {
  controllers.get(id)?.abort()
}
