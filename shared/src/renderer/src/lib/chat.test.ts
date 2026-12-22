import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../common/defaults'
import type { Product } from '../../../common/product'
import type { AiStreamEvent, ChatRequest, ChatTurn, DataOp, Note, Recipe } from '../../../common/types'

// The window's side of the chat, with the main process faked: window.oats records what would
// be saved, and every answer is a stream the test feeds by hand.

type Fake = { req: ChatRequest; emit: (e: AiStreamEvent) => void; aborted: boolean }
const env = vi.hoisted(() => ({ streams: [] as Fake[], saved: [] as unknown[] }))

vi.mock('./ai', async (original) => ({
  ...(await original<typeof import('./ai')>()),
  streamChat: (req: ChatRequest, { onDelta }: { onDelta: (d: string, full: string) => void }) => {
    let full = ''
    let settle!: { resolve: (t: string) => void; reject: (e: Error) => void }
    const promise = new Promise<string>((resolve, reject) => (settle = { resolve, reject }))
    const fake: Fake = {
      req,
      aborted: false,
      emit: (e) => {
        if (e.type === 'delta') onDelta(e.text, (full += e.text))
        else if (e.type === 'done') settle.resolve(e.text)
        else settle.reject(new Error(e.message))
      }
    }
    env.streams.push(fake)
    return {
      promise,
      // Like main: an aborted answer ends as "done" with the text so far.
      abort: () => {
        fake.aborted = true
        settle.resolve(full)
      }
    }
  }
}))

const {
  chatMarkdown,
  chatSource,
  chatsFor,
  chatsHere,
  chatTitle,
  historyFor,
  lastAnswerLine,
  recipePrompt,
  retryChat,
  sendChat,
  unanswered,
  HISTORY_CHARS
} = await import('./chat')
const { useStore } = await import('./store')
const { setProduct } = await import('./product')
const hidesNames = (on: boolean) => setProduct({ features: { hidesNames: on } } as Product)

const note = (id: string, patch: Partial<Note> = {}): Note => ({
  id,
  title: id,
  notesHtml: '',
  notesMarkdown: `Notes of ${id}`,
  transcript: [],
  panels: [],
  folderIds: [],
  attendees: [],
  createdAt: '2026-01-01T10:00:00.000Z',
  updatedAt: '2026-01-01T10:00:00.000Z',
  ...patch
})

const turn = (role: ChatTurn['role'], content: string, patch: Partial<ChatTurn> = {}): ChatTurn => ({
  role,
  content,
  createdAt: '2026-01-01T10:00:00.000Z',
  ...patch
})

/** Lets the awaits inside sendChat (the semantic search) run. */
const settle = () => new Promise((r) => setTimeout(r, 0))
const state = () => useStore.getState()
const chatOf = (id: string) => state().data!.chats.find((c) => c.id === id)!

beforeEach(() => {
  hidesNames(false)
  env.streams = []
  env.saved = []
  ;(globalThis as { window?: unknown }).window = {
    oats: {
      applyData: (ops: DataOp[]) => env.saved.push(...ops),
      semanticSearch: async () => null
    }
  }
  useStore.setState({
    data: {
      notes: [note('n1', { folderIds: ['f1'] }), note('n2')],
      folders: [{ id: 'f1', name: 'Hiring', createdAt: '2026-01-01T09:00:00.000Z' }],
      chats: [],
      templates: [],
      recipes: [],
      settings: DEFAULT_SETTINGS
    },
    chatStreams: {}
  })
})

afterEach(() => {
  delete (globalThis as { window?: unknown }).window
})

describe('chatTitle', () => {
  it('keeps a short question as it is, on one line', () => {
    expect(chatTitle('  What did we\n decide?  ')).toBe('What did we decide?')
  })

  it('cuts a long question at a word', () => {
    const t = chatTitle('What did Andrew and I decide about the pricing of the enterprise plan last week?')
    expect(t).toBe('What did Andrew and I decide about the pricing of the…')
    expect([...t].length).toBeLessThanOrEqual(61)
  })

  it('names a recipe, with the note for a note’s chat', () => {
    const recipe: Recipe = { id: 'tldr', slug: 'tldr', title: 'TL;DR', prompt: 'Sum it up.' }
    expect(chatTitle('Sum it up.', recipe)).toBe('TL;DR')
    expect(chatTitle('Sum it up.', recipe, { title: 'Pricing sync' })).toBe('TL;DR · Pricing sync')
  })
})

describe('recipePrompt', () => {
  const tldr: Recipe = {
    id: 'tldr',
    slug: 'tldr',
    title: 'TL;DR',
    prompt: 'Of this meeting.',
    acrossPrompt: 'Of these meetings.'
  }

  it('asks about the one meeting in a note and about several elsewhere', () => {
    expect(recipePrompt(tldr, 'note')).toBe('Of this meeting.')
    expect(recipePrompt(tldr, 'folder')).toBe('Of these meetings.')
    expect(recipePrompt(tldr, 'all')).toBe('Of these meetings.')
  })

  it('falls back to the one prompt a recipe has', () => {
    const own: Recipe = { id: 'x', slug: 'x', title: 'Mine', prompt: 'My question.' }
    expect(recipePrompt(own, 'all')).toBe('My question.')
  })

  it('has a prompt for several meetings in every built-in recipe', async () => {
    for (const app of ['oats', 'rye']) {
      const { product } = await import(`../../../../../apps/${app}/src/product.ts`)
      for (const r of product.recipes as Recipe[]) expect(r.acrossPrompt, `${app} ${r.id}`).toBeTruthy()
    }
  })
})

describe('historyFor', () => {
  it('sends the whole conversation while it fits', () => {
    const turns = [turn('user', 'Q1'), turn('assistant', 'A1'), turn('user', 'Q2')]
    expect(historyFor(turns)).toEqual({
      messages: turns.map(({ role, content }) => ({ role, content })),
      truncated: false
    })
  })

  it('drops the oldest messages past the limit, but always keeps the last exchange and the question', () => {
    const long = 'x'.repeat(HISTORY_CHARS)
    const turns = [turn('user', 'Q1'), turn('assistant', 'A1'), turn('user', 'Q2'), turn('assistant', long), turn('user', 'Q3')]
    const { messages, truncated } = historyFor(turns)
    expect(messages.map((m) => m.content)).toEqual(['Q2', long, 'Q3'])
    expect(truncated).toBe(true)
  })

  it('starts with a question and leaves out answers that came to nothing', () => {
    const big = 'x'.repeat(HISTORY_CHARS - 5)
    const turns = [
      turn('user', 'Q1'),
      turn('assistant', big),
      turn('user', 'Q2'),
      turn('assistant', '', { status: 'error', error: 'Offline' }),
      turn('user', 'Q2 again'),
      turn('assistant', 'A2'),
      turn('user', 'Q3')
    ]
    expect(historyFor(turns).messages.map((m) => m.content)).toEqual(['Q2', 'Q2 again', 'A2', 'Q3'])
  })
})

describe('unanswered', () => {
  const chat = (messages: ChatTurn[]) => ({ ...state().data!.chats[0], messages })
  it('tells why the last question has no answer', () => {
    useStore.getState().createChat({ title: 't', scope: 'all' })
    expect(unanswered(chat([turn('user', 'Q')]), false)).toBe('interrupted')
    expect(unanswered(chat([turn('user', 'Q')]), true)).toBeNull()
    expect(unanswered(chat([turn('user', 'Q'), turn('assistant', 'half', { status: 'cancelled' })]), false)).toBe('stopped')
    expect(unanswered(chat([turn('user', 'Q'), turn('assistant', '', { status: 'error' })]), false)).toBe('error')
    expect(unanswered(chat([turn('user', 'Q'), turn('assistant', 'A', { status: 'completed' })]), false)).toBeNull()
  })
})

describe('sendChat', () => {
  // Every new message moves the chat's updatedAt, and the chat record is saved again only when it
  // changed: whether it does depends on the clock ticking in between. The clock stands still here and
  // moves only where a test moves it.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('creates a chat with the first question and saves the answer once, when it ends', async () => {
    const id = sendChat({ scope: 'all', text: '  What did we decide?  ' })!
    expect(chatOf(id)).toMatchObject({ title: 'What did we decide?', scope: 'all' })
    expect(chatOf(id).messages).toEqual([expect.objectContaining({ role: 'user', content: 'What did we decide?' })])
    expect(env.saved.map((o) => (o as DataOp).type)).toEqual(['chat', 'chat-append'])

    await settle()
    const [s] = env.streams
    expect(s.req.messages).toEqual([{ role: 'user', content: 'What did we decide?' }])
    expect(s.req.context.map((m) => m.ref)).toEqual(['m1', 'm2'])
    expect(chatOf(id).refs).toEqual({ n1: 'm1', n2: 'm2' })

    const savedBefore = env.saved.length
    s.emit({ type: 'delta', text: 'We agreed ' })
    s.emit({ type: 'delta', text: 'on [it](meeting://m1).' })
    // While it streams the answer lives in the store, not in the chat.
    expect(state().chatStreams[id]).toMatchObject({ content: 'We agreed on [it](meeting://m1).', read: { count: 2, of: 2 } })
    expect(chatOf(id).messages).toHaveLength(1)
    expect(env.saved).toHaveLength(savedBefore)

    // The answer comes a while after the question, so the chat's updatedAt moves.
    vi.setSystemTime(Date.now() + 5_000)
    s.emit({ type: 'done', text: 'We agreed on [it](meeting://m1).' })
    await settle()
    expect(state().chatStreams[id]).toBeUndefined()
    expect(chatOf(id).messages[1]).toMatchObject({
      role: 'assistant',
      content: 'We agreed on [it](meeting://m1).',
      status: 'completed',
      read: { count: 2, of: 2 }
    })
    expect(env.saved.slice(savedBefore).map((o) => (o as DataOp).type)).toEqual(['chat', 'chat-append'])
  })

  it('continues the same chat, sending the conversation and keeping the refs', async () => {
    const id = sendChat({ scope: 'all', text: 'Q1' })!
    await settle()
    env.streams[0].emit({ type: 'done', text: 'A1' })
    await settle()
    expect(sendChat({ chatId: id, scope: 'all', text: 'Q2' })).toBe(id)
    await settle()
    expect(env.streams[1].req.messages.map((m) => m.content)).toEqual(['Q1', 'A1', 'Q2'])
    expect(chatOf(id).refs).toEqual({ n1: 'm1', n2: 'm2' })
    expect(state().data!.chats).toHaveLength(1)
  })

  it('answers a folder’s chat from that folder’s notes and a note’s chat from that note', async () => {
    const folder = sendChat({ scope: 'folder', folderId: 'f1', text: 'Q' })!
    const single = sendChat({ scope: 'note', noteId: 'n2', text: 'Q' })!
    await settle()
    expect(chatOf(folder)).toMatchObject({ scope: 'folder', folderId: 'f1' })
    expect(chatOf(single)).toMatchObject({ scope: 'note', noteId: 'n2' })
    // A note's chat skips the search by meaning, so the order the answers start in is not fixed.
    const of = (scope: string) => env.streams.find((s) => s.req.scope === scope)!.req
    expect(of('folder')).toMatchObject({ folderName: 'Hiring', searched: 1 })
    expect(of('folder').context.map((m) => m.title)).toEqual(['n1'])
    expect(of('note').context.map((m) => m.title)).toEqual(['n2'])
  })

  it('does not take a second question while the chat is answering', async () => {
    const id = sendChat({ scope: 'all', text: 'Q1' })!
    expect(sendChat({ chatId: id, scope: 'all', text: 'Q2' })).toBeNull()
    expect(chatOf(id).messages).toHaveLength(1)
  })

  it('names the chat after a recipe and marks the question with it', () => {
    const recipe: Recipe = { id: 'tldr', slug: 'tldr', title: 'TL;DR', prompt: 'Sum it up.' }
    const id = sendChat({ scope: 'note', noteId: 'n1', text: recipe.prompt, recipe })!
    expect(chatOf(id).title).toBe('TL;DR · n1')
    expect(chatOf(id).messages[0].recipe).toBe('tldr')
  })

  it('keeps an answer that was stopped, with what came so far', async () => {
    const id = sendChat({ scope: 'all', text: 'Q' })!
    await settle()
    env.streams[0].emit({ type: 'delta', text: 'Half an' })
    state().chatStreams[id].stop()
    await settle()
    expect(env.streams[0].aborted).toBe(true)
    expect(chatOf(id).messages[1]).toMatchObject({ content: 'Half an', status: 'cancelled' })
    expect(state().chatStreams[id]).toBeUndefined()
  })

  it('stops before the answer starts, while still searching', async () => {
    const id = sendChat({ scope: 'all', text: 'Q' })!
    state().chatStreams[id].stop()
    await settle()
    expect(env.streams).toHaveLength(0)
    expect(chatOf(id).messages[1]).toMatchObject({ content: '', status: 'cancelled' })
  })

  it('saves an error with the text that came before it', async () => {
    const id = sendChat({ scope: 'all', text: 'Q' })!
    await settle()
    env.streams[0].emit({ type: 'delta', text: 'Part' })
    env.streams[0].emit({ type: 'error', message: 'Rate limited' })
    await settle()
    expect(chatOf(id).messages[1]).toMatchObject({ content: 'Part', status: 'error', error: 'Rate limited' })
  })
})

describe('words that look like names', () => {
  const unsure = vi.fn<(text: string) => Promise<string[]>>()
  beforeEach(() => {
    hidesNames(true)
    Object.assign(window.oats, { unsureNames: unsure })
    unsure.mockReset().mockResolvedValue(['Дрынза', 'Игра'])
  })
  const stream = (id: string) => state().chatStreams[id]

  it('hold the question back until the user decides', async () => {
    const id = sendChat({ text: 'Кто такая Дрынза?', scope: 'note', noteId: 'n1' })!
    await settle()
    expect(env.streams).toHaveLength(0)
    expect(unsure.mock.calls[0][0]).toContain('Notes of n1')
    expect(unsure.mock.calls[0][0]).toContain('Кто такая Дрынза?')
    expect(stream(id).unsure?.words).toEqual(['Дрынза', 'Игра'])
    stream(id).unsure!.send()
    await settle()
    expect(env.streams).toHaveLength(1)
    expect(stream(id).unsure).toBeUndefined()
  })

  it('cancelled, nothing is sent and the question can be retried', async () => {
    const id = sendChat({ text: 'q', scope: 'note', noteId: 'n1' })!
    await settle()
    stream(id).stop()
    await settle()
    expect(env.streams).toHaveLength(0)
    expect(unanswered(chatOf(id), false)).toBe('stopped')
  })

  it('that can’t be looked for keep the question here', async () => {
    unsure.mockRejectedValue(new Error("Error invoking remote method 'names:unsure': Error: Nothing was sent: x"))
    const id = sendChat({ text: 'q', scope: 'note', noteId: 'n1' })!
    await settle()
    expect(env.streams).toHaveLength(0)
    expect(chatOf(id).messages.at(-1)).toMatchObject({ status: 'error', error: 'Nothing was sent: x' })
  })
})

describe('retryChat', () => {
  it('replaces a stopped answer instead of adding a second one', async () => {
    const id = sendChat({ scope: 'all', text: 'Q' })!
    await settle()
    state().chatStreams[id].stop()
    await settle()
    retryChat(id)
    await settle()
    expect(chatOf(id).messages.map((t) => t.role)).toEqual(['user'])
    expect(env.streams[1].req.messages).toEqual([{ role: 'user', content: 'Q' }])
    env.streams[1].emit({ type: 'done', text: 'Full answer' })
    await settle()
    expect(chatOf(id).messages.map((t) => [t.content, t.status])).toEqual([
      ['Q', undefined],
      ['Full answer', 'completed']
    ])
  })

  it('answers a question whose answer never came, as after quitting mid-answer', async () => {
    const chat = state().createChat({ title: 'Q', scope: 'all' })
    state().addChatTurn(chat.id, turn('user', 'Q'))
    retryChat(chat.id)
    await settle()
    expect(env.streams).toHaveLength(1)
    env.streams[0].emit({ type: 'done', text: 'A' })
    await settle()
    expect(chatOf(chat.id).messages.map((t) => t.content)).toEqual(['Q', 'A'])
  })

  it('leaves a finished answer alone', async () => {
    const id = sendChat({ scope: 'all', text: 'Q' })!
    await settle()
    env.streams[0].emit({ type: 'done', text: 'A' })
    await settle()
    retryChat(id)
    expect(env.streams).toHaveLength(1)
    expect(chatOf(id).messages).toHaveLength(2)
  })
})

describe('chats in the list', () => {
  const make = (patch: Parameters<ReturnType<typeof state>['createChat']>[0]) => state().createChat(patch)

  it('names where a chat came from, and says when that note or folder is gone', () => {
    const data = state().data!
    expect(chatSource({ scope: 'all' }, data)).toEqual({ scope: 'all', name: 'All meetings', gone: false })
    expect(chatSource({ scope: 'folder', folderId: 'f1' }, data)).toEqual({ scope: 'folder', name: 'Hiring', gone: false })
    expect(chatSource({ scope: 'note', noteId: 'n2' }, data)).toEqual({ scope: 'note', name: 'n2', gone: false })
    expect(chatSource({ scope: 'note', noteId: 'gone' }, data)).toMatchObject({ name: 'Deleted note', gone: true })
    expect(chatSource({ scope: 'folder', folderId: 'gone' }, data)).toMatchObject({ name: 'Deleted folder', gone: true })
  })

  it('narrows the list to one note’s or folder’s chats', () => {
    const all = make({ title: 'a', scope: 'all' })
    const n1 = make({ title: 'b', scope: 'note', noteId: 'n1' })
    const f1 = make({ title: 'c', scope: 'folder', folderId: 'f1' })
    const chats = state().data!.chats
    expect(chatsFor(chats, {}).map((c) => c.id)).toEqual([f1.id, n1.id, all.id])
    expect(chatsFor(chats, { noteId: 'n1' }).map((c) => c.id)).toEqual([n1.id])
    expect(chatsFor(chats, { folderId: 'f1' }).map((c) => c.id)).toEqual([f1.id])
  })

  it('picks the recent chats of where the field is: all notes, one note or one folder', () => {
    const all = make({ title: 'a', scope: 'all' })
    const n1 = make({ title: 'b', scope: 'note', noteId: 'n1' })
    make({ title: 'c', scope: 'note', noteId: 'n2' })
    const f1 = make({ title: 'd', scope: 'folder', folderId: 'f1' })
    const chats = state().data!.chats
    expect(chatsHere(chats, { scope: 'all' }).map((c) => c.id)).toEqual([all.id])
    expect(chatsHere(chats, { scope: 'note', noteId: 'n1' }).map((c) => c.id)).toEqual([n1.id])
    expect(chatsHere(chats, { scope: 'folder', folderId: 'f1' }).map((c) => c.id)).toEqual([f1.id])
    expect(chatsHere(chats, { scope: 'folder', folderId: 'other' })).toEqual([])
  })

  it('shows the first line of the latest answer that has text, without the marks', () => {
    const c = make({ title: 't', scope: 'all' })
    expect(lastAnswerLine(chatOf(c.id))).toBe('')
    state().addChatTurn(c.id, turn('user', 'Q'))
    state().addChatTurn(c.id, turn('assistant', '\n**We agreed** on [$49](meeting://m1).\n\n- more', { status: 'completed' }))
    state().addChatTurn(c.id, turn('user', 'Q2'))
    state().addChatTurn(c.id, turn('assistant', '', { status: 'error' }))
    expect(lastAnswerLine(chatOf(c.id))).toBe('We agreed on $49.')
  })

  it('copies a chat as Markdown, citing meetings by title', () => {
    const c = make({ title: 'Pricing', scope: 'all' })
    state().updateChat(c.id, { refs: { n1: 'm1', gone: 'm2' } })
    state().addChatTurn(c.id, turn('user', 'What did we agree?'))
    state().addChatTurn(c.id, turn('assistant', 'On [$49](meeting://m1), see [the old one](meeting://m2).'))
    state().addChatTurn(c.id, turn('user', 'And?'))
    state().addChatTurn(c.id, turn('assistant', '', { status: 'error' }))
    expect(chatMarkdown(chatOf(c.id), state().data!.notes)).toBe(
      '# Pricing\n\n**You:** What did we agree?\n\nOn $49 (n1), see the old one.\n\n**You:** And?\n'
    )
  })

  it('keeps a chat whose note was deleted to reading only', () => {
    const c = make({ title: 't', scope: 'note', noteId: 'n2' })
    state().addChatTurn(c.id, turn('user', 'Q'))
    state().addChatTurn(c.id, turn('assistant', 'A', { status: 'completed' }))
    state().deleteNote('n2')
    expect(chatOf(c.id)).toBeDefined()
    expect(sendChat({ chatId: c.id, scope: 'note', noteId: 'n2', text: 'More?' })).toBeNull()
    expect(chatOf(c.id).messages).toHaveLength(2)
  })

  it('deletes a chat for good, stopping an answer still on its way', async () => {
    const id = sendChat({ scope: 'all', text: 'Q' })!
    await settle()
    env.streams[0].emit({ type: 'delta', text: 'Half' })
    state().deleteChat(id)
    await settle()
    expect(env.streams[0].aborted).toBe(true)
    expect(state().chatStreams[id]).toBeUndefined()
    expect(state().data!.chats.find((c) => c.id === id)).toBeUndefined()
    expect(env.saved.at(-1)).toEqual({ type: 'chat-delete', id })
  })

  it('swaps a new chat’s page for the saved chat without stacking it in Back', () => {
    state().navigate({ view: 'chats' })
    state().navigate({ view: 'chat' })
    state().navigate({ view: 'chat', id: 'x' }, { replace: true })
    expect(state().route).toEqual({ view: 'chat', id: 'x' })
    state().back()
    expect(state().route).toEqual({ view: 'chats' })
  })
})
