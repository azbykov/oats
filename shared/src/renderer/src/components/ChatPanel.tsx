import { ArrowUp, FileText, Maximize2, MessageSquare, RotateCcw, Square, SquareSlash, Sparkles, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react'
import type { Chat, ChatScope, ChatTurn, Note, Recipe } from '../../../common/types'
import { chatsHere, historyFor, retryChat, sendChat, unanswered } from '../lib/chat'
import { dayLabel, noteTitle, timeLabel } from '../lib/format'
import { markdownToHtml } from '../lib/markdown'
import { useStore, type ChatStream } from '../lib/store'
import { GrainSpinner } from './Logo'
import { IconButton } from './ui'

/** A saved message, or the answer still on its way (`streaming`). */
type Shown = Pick<ChatTurn, 'role' | 'content' | 'read' | 'status' | 'error' | 'recipe'> & { streaming?: boolean }

const CITE = /meeting:\/\/([\w-]+)/g
const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** Turns the model's meeting://<ref> links into links that open the note. */
function answerHtml(markdown: string, notes: Map<string, Note>) {
  return markdownToHtml(markdown).replace(
    /<a href="meeting:\/\/([\w-]+)"[^>]*>([\s\S]*?)<\/a>/g,
    (_, ref: string, text: string) => {
      const note = notes.get(ref)
      if (!note) return text
      const title = escapeAttr(`${noteTitle(note)} · ${dayLabel(note.createdAt)}`)
      return `<a href="#" class="meeting-cite" data-note-id="${note.id}" title="${title}">${text}</a>`
    }
  )
}

/** The meetings an answer cites, in order of first mention. */
function citedNotes(markdown: string, notes: Map<string, Note>) {
  const refs = new Set([...markdown.matchAll(CITE)].map((m) => m[1]))
  return [...refs].map((r) => notes.get(r)).filter((n): n is Note => !!n)
}

/** Keeps the bottom of a chat in view as messages and the answer come in. */
function useStickToBottom(scroller: RefObject<HTMLElement | null>, deps: unknown[]) {
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight })
  }, deps)
}

/**
 * A chat's messages and the answer on its way, with Retry when the last one didn't come.
 * The same in the panel over a page and in a chat opened across the main area.
 */
export function ChatFeed({
  chat,
  scroller,
  className = ''
}: {
  chat: Chat
  /** What scrolls, to keep the newest message in view. */
  scroller: RefObject<HTMLElement | null>
  className?: string
}) {
  const allNotes = useStore((s) => s.data!.notes)
  const stream = useStore((s) => s.chatStreams[chat.id])

  const messages: Shown[] = useMemo(
    () => [
      ...chat.messages,
      ...(stream ? [{ role: 'assistant' as const, content: stream.content, read: stream.read, streaming: true }] : [])
    ],
    [chat.messages, stream]
  )
  const pending = unanswered(chat, !!stream)
  useStickToBottom(scroller, [messages, pending])

  // A ref in the answers (m1, m2…) → the note it cites; a deleted note has none and stays plain text.
  const byRef = useMemo(() => {
    const byId = new Map(allNotes.map((n) => [n.id, n]))
    const out = new Map<string, Note>()
    for (const [id, ref] of Object.entries(chat.refs)) {
      const note = byId.get(id)
      if (note) out.set(ref, note)
    }
    return out
  }, [allNotes, chat.refs])

  const openCitation = (e: MouseEvent) => {
    const link = (e.target as HTMLElement).closest<HTMLElement>('[data-note-id]')
    if (!link) return
    e.preventDefault()
    useStore.getState().navigate({ view: 'note', id: link.dataset.noteId! })
  }

  return (
    <div onClick={openCitation} className={`space-y-4 select-text ${className}`}>
      {messages.map((m, i) =>
        m.role === 'user' ? (
          <div key={i} className="flex flex-col items-end gap-1">
            {m.recipe && <span className="text-[11px] text-ink-tertiary">/{m.recipe}</span>}
            <div className="max-w-[80%] rounded-[18px] rounded-br-md bg-oats-neutral-150 px-4 py-2.5 text-lg leading-6 whitespace-pre-wrap text-ink-primary dark:bg-fill-soft">
              {m.content}
            </div>
          </div>
        ) : (
          <Answer key={i} message={m} scope={chat.scope} byRef={byRef} />
        )
      )}
      {pending && <Unanswered why={pending} onRetry={() => retryChat(chat.id)} />}
    </div>
  )
}

/** "Only the latest messages are sent", over the input of a chat too long to send whole. */
export function TruncatedNote({ chat, className = '' }: { chat: Chat | undefined; className?: string }) {
  const truncated = useMemo(() => !!chat && historyFor(chat.messages).truncated, [chat])
  if (!truncated) return null
  return <div className={`text-[11px] text-ink-tertiary ${className}`}>Only the latest messages are sent</div>
}

/** The strip at the bottom of a page that holds the chat's input (and the panel, over a note or folder). */
export function ChatBar({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center px-6 pb-5">
      {children}
    </div>
  )
}

/** The question field: "/" opens the recipes, Enter sends, and Stop takes Send's place while answering. */
export function ChatInput({
  placeholder,
  answering,
  disabled,
  autoFocus,
  leading,
  suggestions = 0,
  inputRef: givenRef,
  onSend,
  onFocus,
  onBlur,
  onType,
  onEscape
}: {
  placeholder: string
  /** The answer on its way in this chat, if any: Send turns into Stop. */
  answering?: ChatStream
  disabled?: boolean
  autoFocus?: boolean
  leading?: ReactNode
  /** How many recipes to offer as chips inside the empty field (Granola's "List recent todos"). */
  suggestions?: number
  inputRef?: RefObject<HTMLTextAreaElement | null>
  /** Returns whether the question went; the field is cleared only then. */
  onSend: (text: string, recipe?: Recipe) => boolean
  onFocus?: () => void
  onBlur?: () => void
  /** The text as it is typed. */
  onType?: (text: string) => void
  onEscape?: () => void
}) {
  const recipes = useStore((s) => s.data!.recipes)
  const [input, setInput] = useState('')
  const [recipeIndex, setRecipeIndex] = useState(0)
  const ownRef = useRef<HTMLTextAreaElement>(null)
  const inputRef = givenRef ?? ownRef

  const slashQuery = input.startsWith('/') ? input.slice(1).toLowerCase() : null
  const matches = useMemo(
    () =>
      slashQuery === null || disabled
        ? []
        : recipes.filter((r) => r.slug.includes(slashQuery) || r.title.toLowerCase().includes(slashQuery)),
    [recipes, slashQuery, disabled]
  )

  const send = (text: string, recipe?: Recipe) => {
    if (!text.trim() || answering || disabled) return
    if (onSend(text, recipe)) setInput('')
  }
  const pickRecipe = (i: number) => {
    const r = matches[i]
    if (r) send(r.prompt, r)
  }

  return (
    <div className="pointer-events-auto relative flex w-full max-w-[760px] items-end gap-2">
      {leading}
      <div className="relative min-w-0 flex-1">
        {matches.length > 0 && (
          <div className="absolute bottom-full left-0 mb-2 w-72 rounded-xl border border-hairline bg-surface-elevated p-1 shadow-lg">
            <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium tracking-wide text-ink-tertiary uppercase">
              Recipes
            </div>
            {matches.map((r, i) => (
              <button
                key={r.id}
                type="button"
                onMouseEnter={() => setRecipeIndex(i)}
                onClick={() => pickRecipe(i)}
                className={`flex w-full cursor-default items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] ${i === recipeIndex ? 'bg-fill-soft' : ''}`}
              >
                <span className="text-ink-primary">{r.title}</span>
                <span className="text-[11px] text-ink-tertiary">/{r.slug}</span>
              </button>
            ))}
          </div>
        )}
        <div
          className={`flex min-h-[54px] items-end gap-1.5 rounded-[27px] border border-hairline bg-surface-elevated py-1.5 pr-1.5 pl-6 shadow-[0_8px_24px_-12px_rgba(41,41,41,0.15)] ${disabled ? 'opacity-60' : ''}`}
          onClick={() => inputRef.current?.focus()}
        >
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            disabled={disabled}
            autoFocus={autoFocus}
            placeholder={placeholder}
            onFocus={onFocus}
            onBlur={onBlur}
            onChange={(e) => {
              setInput(e.target.value)
              onType?.(e.target.value)
              setRecipeIndex(0)
            }}
            onKeyDown={(e) => {
              if (matches.length) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setRecipeIndex((i) => (i + 1) % matches.length)
                  return
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setRecipeIndex((i) => (i - 1 + matches.length) % matches.length)
                  return
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault()
                  pickRecipe(recipeIndex)
                  return
                }
              }
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send(input)
              }
              if (e.key === 'Escape') onEscape?.()
            }}
            className="field-sizing-content max-h-40 min-h-7 flex-1 resize-none bg-transparent py-[9px] text-lg leading-[22px] text-ink-primary caret-fill-accent outline-none placeholder:text-ink-secondary"
          />
          {!input && !answering && !disabled &&
            recipes.slice(0, suggestions).map((r) => (
              <button
                key={r.id}
                type="button"
                title={`/${r.slug}`}
                onClick={(e) => {
                  e.stopPropagation()
                  send(r.prompt, r)
                }}
                className="hidden h-10 shrink-0 cursor-default items-center gap-1.5 rounded-full border border-hairline px-3.5 text-base whitespace-nowrap text-ink-primary hover:bg-fill-soft sm:inline-flex"
              >
                <SquareSlash size={15} className="text-ink-secondary" />
                {r.title}
              </button>
            ))}
          {answering ? (
            <IconButton label="Stop" className="size-10! rounded-full bg-fill-soft" onClick={answering.stop}>
              <Square size={12} fill="currentColor" />
            </IconButton>
          ) : (
            <button
              type="button"
              aria-label="Send"
              disabled={!input.trim() || disabled}
              onClick={() => send(input)}
              className={`size-10 shrink-0 cursor-default items-center justify-center rounded-full bg-fill-primary text-surface transition-opacity disabled:opacity-20 ${input ? 'flex' : 'hidden'}`}
            >
              <ArrowUp size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/** The chat over the home page, a note or a folder: a panel over the page above the question field. */
export function ChatDock({
  scope,
  noteId,
  folderId,
  leading,
  above,
  suggestions = 1
}: {
  scope: ChatScope
  noteId?: string
  folderId?: string
  leading?: ReactNode
  above?: ReactNode
  /** Recipe chips in the empty field. */
  suggestions?: number
}) {
  const folderName = useStore((s) => s.data!.folders.find((f) => f.id === folderId)?.name)
  const allChats = useStore((s) => s.data!.chats)
  const here = useMemo(() => chatsHere(allChats, { scope, noteId, folderId }), [allChats, scope, noteId, folderId])
  // The chat open in the panel; null until the first question of a new chat.
  const [chatId, setChatId] = useState<string | null>(null)
  // Recent chats over the empty field, while it has focus and no chat is open.
  const [recentShown, setRecentShown] = useState(false)
  const chat = useStore((s) => (chatId ? s.data!.chats.find((c) => c.id === chatId) : undefined))
  const stream = useStore((s) => (chatId ? s.chatStreams[chatId] : undefined))
  const [open, setOpen] = useState(false)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const hasMessages = !!chat?.messages.length

  const send = (text: string, recipe?: Recipe) => {
    const id = sendChat({ chatId, scope, noteId, folderId, text, recipe })
    if (!id) return false
    setChatId(id)
    setOpen(true)
    setRecentShown(false)
    return true
  }

  const continueChat = (id: string) => {
    setChatId(id)
    setOpen(true)
    setRecentShown(false)
    inputRef.current?.focus()
  }

  return (
    <ChatBar>
      {open && chat && hasMessages && (
        <div className="pointer-events-auto mb-3 flex max-h-[60vh] w-full max-w-[760px] flex-col rounded-[20px] border border-hairline bg-surface-elevated shadow-[0_16px_40px_-20px_rgba(41,41,41,0.25)]">
          <div className="flex items-center justify-between px-4 pt-2.5 pb-1">
            <span className="flex items-center gap-1.5 text-sm text-ink-secondary">
              <Sparkles size={13} />{' '}
              {scope === 'note'
                ? 'Chat about this meeting'
                : scope === 'folder'
                  ? `Chat about “${folderName ?? 'this folder'}”`
                  : 'Chat across all your notes'}
            </span>
            <div className="flex items-center gap-1">
              <IconButton
                label="Open in Chats"
                size="sm"
                onClick={() => useStore.getState().navigate({ view: 'chat', id: chat.id })}
              >
                <Maximize2 size={13} />
              </IconButton>
              <button
                type="button"
                className="cursor-default rounded-full border border-hairline px-2.5 py-1 text-sm text-ink-primary hover:bg-fill-soft"
                // The chat stays saved, and an answer still coming is finished and saved too.
                onClick={() => {
                  setChatId(null)
                  inputRef.current?.focus()
                }}
              >
                New chat
              </button>
              <IconButton label="Close chat" size="sm" onClick={() => setOpen(false)}>
                <X size={14} />
              </IconButton>
            </div>
          </div>
          <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-6 pt-3 pb-5">
            <ChatFeed chat={chat} scroller={scrollRef} />
          </div>
          <TruncatedNote chat={chat} className="border-t border-hairline px-5 py-1.5" />
        </div>
      )}

      {recentShown && !(open && hasMessages) && here.length > 0 && (
        <RecentChats
          chats={here}
          onPick={continueChat}
          onAll={() =>
            useStore
              .getState()
              .navigate(
                scope === 'note' ? { view: 'chats', noteId } : scope === 'folder' ? { view: 'chats', folderId } : { view: 'chats' }
              )
          }
        />
      )}

      {above && <div className="pointer-events-auto mb-3">{above}</div>}

      <ChatInput
        inputRef={inputRef}
        leading={leading}
        placeholder={hasMessages ? 'Ask a follow-up' : 'Ask anything'}
        suggestions={hasMessages ? 0 : suggestions}
        answering={stream}
        onSend={send}
        onFocus={() => (hasMessages ? setOpen(true) : setRecentShown(true))}
        onBlur={() => setRecentShown(false)}
        onType={(text) => setRecentShown(!text && !hasMessages)}
        onEscape={() => {
          setOpen(false)
          setRecentShown(false)
        }}
      />
    </ChatBar>
  )
}

const RECENT = 5

/**
 * The latest chats started here, to pick one up again; "All (N)" opens them in Chats.
 * Picking keeps the field's focus (mousedown doesn't take it), so the list doesn't close first.
 */
function RecentChats({ chats, onPick, onAll }: { chats: Chat[]; onPick: (id: string) => void; onAll: () => void }) {
  const answering = useStore((s) => s.chatStreams)
  return (
    <div
      onMouseDown={(e) => e.preventDefault()}
      className="pointer-events-auto mb-3 w-full max-w-[760px] rounded-[20px] border border-hairline bg-surface-elevated p-1.5 shadow-[0_16px_40px_-20px_rgba(41,41,41,0.25)]"
    >
      <div className="flex items-center justify-between px-2.5 pt-1 pb-1">
        <span className="text-[11px] font-medium tracking-wide text-ink-tertiary uppercase">Recent chats</span>
        {chats.length > RECENT && (
          <button
            type="button"
            onClick={onAll}
            className="cursor-default rounded-md px-1.5 py-0.5 text-[12px] text-ink-tertiary hover:bg-fill-soft hover:text-ink-primary"
          >
            All ({chats.length})
          </button>
        )}
      </div>
      {chats.slice(0, RECENT).map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => onPick(c.id)}
          className="flex w-full cursor-default items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] hover:bg-fill-soft"
        >
          {answering[c.id] ? (
            <GrainSpinner className="size-3.5 shrink-0 text-ink-tertiary" />
          ) : (
            <MessageSquare size={14} className="shrink-0 text-ink-tertiary" />
          )}
          <span className="min-w-0 flex-1 truncate text-ink-primary">{c.title}</span>
          <span className="shrink-0 text-[12px] text-ink-tertiary tabular-nums">
            {dayLabel(c.updatedAt) === 'Today' ? timeLabel(c.updatedAt) : dayLabel(c.updatedAt)}
          </span>
        </button>
      ))}
    </div>
  )
}

function Answer({ message: m, scope, byRef }: { message: Shown; scope: ChatScope; byRef: Map<string, Note> }) {
  return (
    <div>
      {m.read && (
        <div className="mb-1.5 text-[12px] text-ink-tertiary">
          {m.read.of === 0
            ? 'No meetings to search yet'
            : m.read.count < m.read.of
              ? `Read ${m.read.count} most relevant of ${m.read.of} meetings`
              : `Read ${m.read.of} meeting${m.read.of === 1 ? '' : 's'}`}
        </div>
      )}
      {m.content ? (
        <div
          className="markdown-chat text-lg leading-[26px] text-ink-primary"
          dangerouslySetInnerHTML={{ __html: answerHtml(m.content, byRef) }}
        />
      ) : (
        m.streaming && (
          <div className="flex items-center gap-2 text-[14px] text-ink-secondary">
            <GrainSpinner />
            <span className="shimmer-text">{scope !== 'note' && !m.read ? 'Searching your meetings…' : 'Thinking…'}</span>
          </div>
        )
      )}
      {m.status === 'cancelled' && <div className="mt-1.5 text-[12px] text-ink-tertiary">Stopped</div>}
      {m.status === 'error' && (
        <div className="mt-1.5 text-[13px] text-ink-danger">{m.error ?? 'The answer didn’t come.'}</div>
      )}
      {!m.streaming && <Sources notes={citedNotes(m.content, byRef)} />}
    </div>
  )
}

/** Retry under the last answer when it was stopped or failed, or under a question whose answer never came. */
function Unanswered({ why, onRetry }: { why: 'interrupted' | 'stopped' | 'error'; onRetry: () => void }) {
  return (
    <div className="-mt-2 flex items-center gap-2 text-[13px]">
      {why === 'interrupted' && <span className="text-ink-tertiary">The answer didn’t finish</span>}
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex cursor-default items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] text-ink-secondary hover:bg-fill-soft hover:text-ink-primary"
      >
        <RotateCcw size={12} />
        Retry
      </button>
    </div>
  )
}

function Sources({ notes }: { notes: Note[] }) {
  if (!notes.length) return null
  return (
    <div className="mt-2.5 flex flex-wrap gap-1.5">
      {notes.map((n) => (
        <button
          key={n.id}
          type="button"
          data-note-id={n.id}
          className="inline-flex h-8 max-w-72 cursor-default items-center gap-2 rounded-xl border border-hairline bg-surface-elevated px-2.5 text-sm text-ink-primary hover:bg-fill-soft"
        >
          <FileText size={12} className="shrink-0" />
          <span className="truncate">{noteTitle(n)}</span>
          <span className="shrink-0 text-ink-tertiary">{dayLabel(n.createdAt)}</span>
        </button>
      ))}
    </div>
  )
}
