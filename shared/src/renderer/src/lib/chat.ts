import type { AppData, Chat, ChatMessage, ChatScope, ChatTurn, Note, Recipe } from '../../../common/types'
import { streamChat, UnhiddenError } from './ai'
import { fullDate, noteTitle } from './format'
import { wordsToAsk } from './hidden'
import { chatContext } from './retrieval'
import { useStore } from './store'

// Saved chats (docs/chats.md): sending a question, writing the answer down when it ends,
// Stop and Retry. The answer on its way lives in the store's chatStreams, not in the panel,
// so it carries on, and is saved, when the panel closes or another chat is opened.

/** How much of the earlier conversation goes to the model with a question, in characters. */
export const HISTORY_CHARS = 40_000
const TITLE_CHARS = 60

const now = () => new Date().toISOString()

/** What a recipe asks: about the one meeting in a note's chat, about several anywhere else. */
export function recipePrompt(recipe: Recipe, scope: ChatScope) {
  return scope === 'note' ? recipe.prompt : (recipe.acrossPrompt ?? recipe.prompt)
}

/** A new chat's title: the first question cut at a word, or the recipe it was asked with. */
export function chatTitle(question: string, recipe?: Recipe, note?: Pick<Note, 'title'>) {
  if (recipe) return note ? `${recipe.title} · ${noteTitle(note)}` : recipe.title
  const text = question.replace(/\s+/g, ' ').trim()
  if ([...text].length <= TITLE_CHARS) return text
  const cut = [...text].slice(0, TITLE_CHARS).join('')
  const space = cut.lastIndexOf(' ')
  return `${(space > TITLE_CHARS / 2 ? cut.slice(0, space) : cut).trimEnd()}…`
}

/**
 * The conversation the model gets with the newest question (the last turn): the latest
 * question and the exchange before it always, older messages while they fit HISTORY_CHARS.
 * Answers that came to nothing (an error before any text) are left out.
 */
export function historyFor(turns: ChatTurn[]): { messages: ChatMessage[]; truncated: boolean } {
  const usable = turns.filter((t) => t.content.trim())
  const kept: ChatTurn[] = []
  let size = 0
  for (let i = usable.length - 1; i >= 0; i--) {
    const t = usable[i]
    if (kept.length >= 3 && size + t.content.length > HISTORY_CHARS) break
    kept.unshift(t)
    size += t.content.length
  }
  // The conversation the model sees starts with a question.
  while (kept[0]?.role === 'assistant') kept.shift()
  return {
    messages: kept.map(({ role, content }) => ({ role, content })),
    truncated: kept.length < usable.length
  }
}

/** Why a chat has no answer coming after its last question, if it needs Retry. */
export function unanswered(chat: Chat | undefined, streaming: boolean): 'interrupted' | 'stopped' | 'error' | null {
  const last = chat?.messages.at(-1)
  if (streaming || !last) return null
  if (last.role === 'user') return 'interrupted'
  if (last.status === 'cancelled') return 'stopped'
  if (last.status === 'error') return 'error'
  return null
}

/** Where a chat was started, by name, and whether that note or folder has been deleted since. */
export function chatSource(
  chat: Pick<Chat, 'scope' | 'noteId' | 'folderId'>,
  data: Pick<AppData, 'notes' | 'folders'>
): { scope: ChatScope; name: string; gone: boolean } {
  if (chat.scope === 'note') {
    const note = data.notes.find((n) => n.id === chat.noteId)
    return { scope: 'note', name: note ? noteTitle(note) : 'Deleted note', gone: !note }
  }
  if (chat.scope === 'folder') {
    const folder = data.folders.find((f) => f.id === chat.folderId)
    return { scope: 'folder', name: folder?.name ?? 'Deleted folder', gone: !folder }
  }
  return { scope: 'all', name: 'All meetings', gone: false }
}

/** The chats of one note or folder ("All (N)" under its chat), or all of them. */
export function chatsFor(chats: Chat[], filter: { noteId?: string; folderId?: string }) {
  if (filter.noteId) return chats.filter((c) => c.scope === 'note' && c.noteId === filter.noteId)
  if (filter.folderId) return chats.filter((c) => c.scope === 'folder' && c.folderId === filter.folderId)
  return chats
}

/** The chats started where `where` is: across all notes on the home page, a note's in the note, a folder's in the folder. */
export function chatsHere(chats: Chat[], where: { scope: ChatScope; noteId?: string; folderId?: string }) {
  if (where.scope === 'note') return chats.filter((c) => c.scope === 'note' && c.noteId === where.noteId)
  if (where.scope === 'folder') return chats.filter((c) => c.scope === 'folder' && c.folderId === where.folderId)
  return chats.filter((c) => c.scope === 'all')
}

/** Markdown as plain text: links keep their words, marks go. */
const plain = (markdown: string) =>
  markdown
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>]+/g, '')
    .trim()

/** The first line of the latest answer with text, for the row in the list. */
export function lastAnswerLine(chat: Chat) {
  const answer = [...chat.messages].reverse().find((t) => t.role === 'assistant' && t.content.trim())
  const line = answer?.content.split('\n').map(plain).find(Boolean)
  return line ?? ''
}

/** The conversation as Markdown, for Copy: links to meetings become the meeting's title. */
export function chatMarkdown(chat: Chat, notes: Note[]) {
  const byRef = new Map<string, string>()
  for (const [id, ref] of Object.entries(chat.refs)) {
    const note = notes.find((n) => n.id === id)
    if (note) byRef.set(ref, noteTitle(note))
  }
  const cite = (text: string) =>
    text.replace(/\[([^\]]*)\]\(meeting:\/\/([\w-]+)\)/g, (_, words: string, ref: string) =>
      byRef.has(ref) ? `${words} (${byRef.get(ref)})` : words
    )
  const turns = chat.messages
    .filter((t) => t.content.trim())
    .map((t) => (t.role === 'user' ? `**You:** ${t.content.trim()}` : cite(t.content.trim())))
  return [`# ${chat.title}`, ...turns].join('\n\n') + '\n'
}

/** The notes a chat answers from, as they are now. */
function pool(chat: Chat, notes: Note[]) {
  if (chat.scope === 'note') return notes.filter((n) => n.id === chat.noteId)
  if (chat.scope === 'folder') return notes.filter((n) => n.folderIds.includes(chat.folderId!))
  return notes
}

/**
 * Asks a question in the chat `chatId`, or in a new chat of `scope` when there is none.
 * Returns the chat's id, or null when there was nothing to ask or it is already answering.
 */
export function sendChat({
  chatId,
  scope,
  noteId,
  folderId,
  text,
  recipe
}: {
  chatId?: string | null
  scope: ChatScope
  noteId?: string
  folderId?: string
  text: string
  recipe?: Recipe
}): string | null {
  const question = text.trim()
  const store = useStore.getState()
  if (!question || !store.data) return null
  let chat = chatId ? store.data.chats.find((c) => c.id === chatId) : undefined
  if (chat && (store.chatStreams[chat.id] || chatSource(chat, store.data).gone)) return null
  if (!chat) {
    const note = noteId ? store.data.notes.find((n) => n.id === noteId) : undefined
    chat = store.createChat({
      title: chatTitle(question, recipe, scope === 'note' ? note : undefined),
      scope,
      ...(scope === 'note' && { noteId }),
      ...(scope === 'folder' && { folderId })
    })
  }
  store.addChatTurn(chat.id, { role: 'user', content: question, createdAt: now(), ...(recipe && { recipe: recipe.slug }) })
  void answer(chat.id)
  return chat.id
}

/** Answers the last question again, in place of the answer that was stopped, failed or never came. */
export function retryChat(chatId: string) {
  const store = useStore.getState()
  const chat = store.data?.chats.find((c) => c.id === chatId)
  if (!chat || store.chatStreams[chatId] || !unanswered(chat, false)) return
  if (chat.messages.at(-1)?.role === 'assistant') store.dropLastChatTurn(chatId)
  void answer(chatId)
}

async function answer(chatId: string) {
  const store = useStore.getState
  let stopped = false
  let finished = false
  let stream: { abort: () => void } | undefined
  let read: { count: number; of: number } | undefined

  // The answer is written to the chat once, when it ends: every delta would be hundreds of saves.
  const finish = (status: ChatTurn['status'], content: string, error?: string, word?: string) => {
    if (finished) return
    finished = true
    store().setChatStream(chatId, null)
    store().addChatTurn(chatId, {
      role: 'assistant',
      content,
      createdAt: now(),
      status,
      ...(read && { read }),
      ...(error && { error }),
      ...(word && { word })
    })
  }

  store().setChatStream(chatId, {
    content: '',
    stop: () => {
      stopped = true
      // Still searching: nothing is on its way yet, so it ends here.
      if (stream) stream.abort()
      else finish('cancelled', '')
    }
  })

  const { data } = store()
  const chat = data?.chats.find((c) => c.id === chatId)
  if (!data || !chat) return finish('error', '', 'This chat was deleted.')
  const notes = pool(chat, data.notes)
  // Earlier questions steer the search too, for follow-ups like "and what did she say about it?"
  const query = chat.messages
    .filter((t) => t.role === 'user')
    .slice(-3)
    .map((t) => t.content)
    .join('\n')
  // Passages found by meaning, when the local model is downloaded (Settings → AI).
  const semantic =
    chat.scope === 'note' || !notes.length
      ? null
      : await window.oats.semanticSearch(query, notes.map((n) => n.id), 60).catch(() => null)
  if (stopped) return

  // Each meeting keeps its ref for the whole chat, so earlier answers stay linked.
  const refs = { ...chat.refs }
  const refFor = (id: string) => (refs[id] ??= `m${Object.keys(refs).length + 1}`)
  const context = chatContext(notes, query, refFor, chat.scope === 'note' ? { perMeeting: Infinity } : { semantic })
  if (Object.keys(refs).length !== Object.keys(chat.refs).length) store().updateChat(chatId, { refs })
  read = chat.scope === 'note' ? undefined : { count: context.length, of: notes.length }
  store().patchChatStream(chatId, { read })

  const { messages } = historyFor(chat.messages)
  try {
    const words = await wordsToAsk([...context.flatMap((m) => [m.title, m.notesMarkdown, m.transcript]), ...messages.map((m) => m.content)])
    if (stopped) return
    if (words.length) {
      // Stopping here ends the answer, and nothing waits for this any more.
      await new Promise<void>((send) => store().patchChatStream(chatId, { unsure: { words, send } }))
      store().patchChatStream(chatId, { unsure: undefined })
    }
  } catch (err) {
    return finish('error', '', (err as Error).message)
  }

  const s = streamChat(
    {
      messages,
      context,
      scope: chat.scope,
      folderName: data.folders.find((f) => f.id === chat.folderId)?.name,
      searched: notes.length,
      today: fullDate(now())
    },
    { onDelta: (_d, full) => store().patchChatStream(chatId, { content: full }) }
  )
  stream = s
  try {
    // A stopped answer ends as "done" with what came so far.
    const text = await s.promise
    finish(stopped ? 'cancelled' : 'completed', text)
  } catch (err) {
    finish('error', store().chatStreams[chatId]?.content ?? '', (err as Error).message, err instanceof UnhiddenError ? err.word : undefined)
  }
}
