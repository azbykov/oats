import {
  ArrowUp,
  ChevronDown,
  FileText,
  History,
  LayoutGrid,
  Maximize2,
  MessageSquare,
  RotateCcw,
  Square,
  SquarePen,
  SquareSlash,
  Sparkles,
  X
} from 'lucide-react'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject
} from 'react'
import type { Chat, ChatScope, ChatTurn, Note, Recipe } from '../../../common/types'
import { chatsHere, historyFor, recipePrompt, retryChat, sendChat, unanswered } from '../lib/chat'
import { nextThinkingWord, THINKING_EVERY, THINKING_WORDS } from '../lib/thinking'
import { dayLabel, groupByDay, noteTitle, timeLabel } from '../lib/format'
import { markdownToHtml } from '../lib/markdown'
import { useStore, type ChatStream } from '../lib/store'
import { GrainSpinner, GrainThinking } from './Logo'
import { IconButton, Popover } from './ui'
import { UnhiddenActions, UnsureNamesBar } from './UnsureNames'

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
      ...(stream && !stream.unsure ? [{ role: 'assistant' as const, content: stream.content, read: stream.read, streaming: true }] : [])
    ],
    [chat.messages, stream]
  )
  const pending = unanswered(chat, !!stream)
  useStickToBottom(scroller, [messages, pending, stream?.unsure])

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
    <div onClick={openCitation} className={`space-y-3 select-text ${className}`}>
      {messages.map((m, i) =>
        m.role === 'user' ? (
          <div key={i} className="flex flex-col items-end gap-1">
            {m.recipe && <span className="text-[11px] text-ink-tertiary">/{m.recipe}</span>}
            <div className="max-w-[80%] rounded-2xl rounded-br-md bg-oats-neutral-150 px-3 py-1.5 text-[14px] leading-[21px] whitespace-pre-wrap text-ink-primary dark:bg-fill-soft">
              {m.content}
            </div>
          </div>
        ) : (
          <Answer key={i} message={m} scope={chat.scope} byRef={byRef} />
        )
      )}
      {stream?.unsure && (
        <UnsureNamesBar action="send" words={stream.unsure.words} onDone={stream.unsure.send} onCancel={stream.stop} />
      )}
      {pending === 'error' && chat.messages.at(-1)?.word && (
        <UnhiddenActions word={chat.messages.at(-1)!.word!} onDone={() => retryChat(chat.id)} />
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
  scope,
  answering,
  disabled,
  autoFocus,
  leading,
  leadingHidden = false,
  suggestions = 0,
  inputRef: givenRef,
  onSend,
  onFocus,
  onBlur,
  onType,
  onEscape
}: {
  placeholder: string
  /** What the chat is about, so a recipe asks about one meeting or several. */
  scope: ChatScope
  /** The answer on its way in this chat, if any: Send turns into Stop. */
  answering?: ChatStream
  disabled?: boolean
  autoFocus?: boolean
  leading?: ReactNode
  /** Folds `leading` away, while the chat above is open (Granola). */
  leadingHidden?: boolean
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
    if (r) send(recipePrompt(r, scope), r)
  }

  return (
    <div className="pointer-events-auto relative flex w-full max-w-[760px] items-end gap-2">
      {leading && (
        <div className="chat-leading shrink-0" data-hidden={leadingHidden} inert={leadingHidden}>
          {leading}
        </div>
      )}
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
          className={`chat-pill flex min-h-11 items-end gap-1.5 rounded-[22px] border border-hairline bg-surface-elevated py-1.5 pr-1.5 pl-4 shadow-[0_8px_24px_-12px_rgba(41,41,41,0.15)] transition-[border-color,box-shadow] focus-within:border-fill-accent/50 focus-within:ring-3 focus-within:ring-fill-accent-soft ${disabled ? 'opacity-60' : ''}`}
          // A click opens the chat too: the field may already have focus, after Close for one.
          onClick={() => {
            inputRef.current?.focus()
            onFocus?.()
          }}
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
            className="field-sizing-content max-h-40 min-h-7 flex-1 resize-none bg-transparent py-1.5 text-[14px] leading-5 text-ink-primary caret-fill-accent outline-none placeholder:text-ink-secondary"
          />
          {!input && !answering && !disabled &&
            recipes.slice(0, suggestions).map((r) => (
              <button
                key={r.id}
                type="button"
                title={`/${r.slug}`}
                onClick={(e) => {
                  e.stopPropagation()
                  send(recipePrompt(r, scope), r)
                }}
                className="hidden h-8 shrink-0 cursor-default items-center gap-1.5 rounded-full border border-hairline px-2.5 text-sm whitespace-nowrap text-ink-primary hover:bg-fill-soft sm:inline-flex"
              >
                <SquareSlash size={14} className="text-ink-secondary" />
                {r.title}
              </button>
            ))}
          {answering ? (
            // rounded-full! because IconButton's own rounded-lg comes later in the CSS and would win.
            <IconButton label="Stop" className="size-8! rounded-full! bg-fill-soft" onClick={answering.stop}>
              <Square size={9} fill="currentColor" />
            </IconButton>
          ) : (
            <button
              type="button"
              aria-label="Send"
              disabled={!input.trim() || disabled}
              onClick={() => send(input)}
              className={`size-8 shrink-0 cursor-default items-center justify-center rounded-full bg-fill-primary text-surface transition-opacity disabled:opacity-20 ${input ? 'flex' : 'hidden'}`}
            >
              <ArrowUp size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * The chat over the home page, a note or a folder: the question field at the bottom, and above it,
 * in one card with it, the open chat (Granola's floating chat). styles.css has the motion.
 */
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
  // The chat picked in the panel, for this note or folder: null for a new one until its first
  // question. Nothing picked: in a note, its latest chat (as in Granola); elsewhere a new one.
  const place = `${scope}:${noteId ?? folderId ?? ''}`
  const [picked, setPicked] = useState<{ place: string; id: string | null } | null>(null)
  const chatId = picked?.place === place ? picked.id : scope === 'note' ? (here[0]?.id ?? null) : null
  const setChatId = (id: string | null) => setPicked({ place, id })
  // Recent chats over the empty field, while it has focus and no chat is open.
  const [recentShown, setRecentShown] = useState(false)
  const chat = useStore((s) => (chatId ? s.data!.chats.find((c) => c.id === chatId) : undefined))
  const stream = useStore((s) => (chatId ? s.chatStreams[chatId] : undefined))
  const [open, setOpen] = useState(false)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const hasMessages = !!chat?.messages.length
  const [height, setHeight] = useChatHeight()
  const [resizing, setResizing] = useState(false)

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

  // The panel is out while a chat with something in it is open; it folds away otherwise.
  const expanded = open && hasMessages

  return (
    <ChatBar>
      {recentShown && !expanded && here.length > 0 && (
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

      {/* Granola's floating chat: one card holds the chat and, 4px in from its edge, the field. */}
      <div
        className="chat-float pointer-events-auto relative isolate -m-1 flex w-[calc(100%+8px)] max-w-[768px] flex-col"
        data-open={expanded}
        data-resizing={resizing}
      >
        <div
          aria-hidden
          className="chat-float-card absolute inset-0 rounded-[26px] border border-hairline bg-surface-elevated shadow-[0_16px_40px_-20px_rgba(41,41,41,0.3)]"
        />
        {expanded && <ResizeHandle height={height} onResize={setHeight} onResizing={setResizing} />}
        <div
          className="chat-float-body relative z-10 flex min-h-0 flex-col overflow-hidden rounded-t-[26px]"
          style={{ height: expanded ? `min(${height}px, calc(100vh - 180px))` : 0 }}
          inert={!expanded}
        >
          {chat && hasMessages && (
            <>
              <div className="flex shrink-0 items-center justify-between px-3 pt-2.5 pb-0.5">
                <ChatHistory
                  chats={here}
                  current={chat.id}
                  label={
                    scope === 'note'
                      ? 'Chats about this meeting'
                      : scope === 'folder'
                        ? `Chats about “${folderName ?? 'this folder'}”`
                        : 'Chats across all your notes'
                  }
                  onPick={continueChat}
                />
                <div className="flex items-center gap-0.5">
                  <IconButton
                    label="New chat"
                    // The chat stays saved, and an answer still coming is finished and saved too.
                    onClick={() => {
                      setChatId(null)
                      inputRef.current?.focus()
                    }}
                  >
                    <SquarePen size={15} />
                  </IconButton>
                  <IconButton
                    label="Open in Chats"
                    onClick={() => useStore.getState().navigate({ view: 'chat', id: chat.id })}
                  >
                    <Maximize2 size={15} />
                  </IconButton>
                  <IconButton label="Close chat" onClick={() => setOpen(false)}>
                    <X size={15} />
                  </IconButton>
                </div>
              </div>
              <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-3">
                <ChatFeed chat={chat} scroller={scrollRef} />
              </div>
              <TruncatedNote chat={chat} className="border-t border-hairline px-5 py-1.5" />
              <RecipeRow scope={scope} disabled={!!stream} onPick={(r) => send(recipePrompt(r, scope), r)} />
            </>
          )}
        </div>
        <div className="relative z-10 p-1">
          <ChatInput
            inputRef={inputRef}
            leading={leading}
            leadingHidden={expanded}
            placeholder={hasMessages ? 'Ask a follow-up' : 'Ask anything'}
            scope={scope}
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
        </div>
      </div>
    </ChatBar>
  )
}

const HEIGHT_KEY = 'chat-height'
const MIN_HEIGHT = 160

/** The chat's height over the field: 400px at first (Granola's), then as the user last dragged it. */
function useChatHeight() {
  const [height, setHeight] = useState(() => Number(localStorage.getItem(HEIGHT_KEY)) || 400)
  const set = (h: number) => {
    setHeight(h)
    localStorage.setItem(HEIGHT_KEY, String(Math.round(h)))
  }
  return [height, set] as const
}

/** A bar along the top of the open chat to drag it taller or shorter, shown on hover (Granola). */
function ResizeHandle({
  height,
  onResize,
  onResizing
}: {
  height: number
  onResize: (h: number) => void
  onResizing: (on: boolean) => void
}) {
  const [dragging, setDragging] = useState(false)
  const start = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const y = e.clientY
    const from = Math.min(height, window.innerHeight - 180)
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    setDragging(true)
    onResizing(true)
    const move = (m: PointerEvent) =>
      onResize(Math.max(MIN_HEIGHT, Math.min(window.innerHeight - 180, from + y - m.clientY)))
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      setDragging(false)
      onResizing(false)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }
  return (
    <div
      onPointerDown={start}
      className="group/resizer absolute top-0 left-1/2 z-30 flex h-3 w-48 -translate-x-1/2 cursor-ns-resize items-center justify-center"
    >
      <div
        className={`h-1 w-full rounded-full transition ${dragging ? 'bg-ink-tertiary opacity-100' : 'bg-ink-tertiary opacity-0 group-hover/resizer:opacity-60'}`}
      />
    </div>
  )
}

const RECIPES_IN_ROW = 4

/**
 * Recipes along the bottom of an open chat panel, as plain links (Granola): the first few, and
 * "All recipes" for the rest. Each asks its question in the chat that is open.
 */
function RecipeRow({ scope, disabled, onPick }: { scope: ChatScope; disabled: boolean; onPick: (r: Recipe) => void }) {
  const recipes = useStore((s) => s.data!.recipes)
  if (!recipes.length) return null
  const link =
    'inline-flex shrink-0 cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm whitespace-nowrap text-ink-secondary hover:bg-fill-soft hover:text-ink-primary disabled:opacity-40'
  return (
    <div className="flex items-center gap-1 px-3.5 pt-1 pb-2.5">
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
        {recipes.slice(0, RECIPES_IN_ROW).map((r) => (
          <button
            key={r.id}
            type="button"
            title={recipePrompt(r, scope)}
            disabled={disabled}
            onClick={() => onPick(r)}
            className={link}
          >
            <SquareSlash size={14} />
            {r.title}
          </button>
        ))}
      </div>
      <Popover
        align="right"
        side="top"
        className="w-72 p-1.5!"
        trigger={({ toggle }) => (
          <button type="button" disabled={disabled} onClick={toggle} className={link}>
            <LayoutGrid size={14} />
            All recipes
          </button>
        )}
      >
        {(close) =>
          recipes.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => {
                close()
                onPick(r)
              }}
              className="flex w-full cursor-default items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-base text-ink-primary hover:bg-fill-soft"
            >
              <span className="truncate">{r.title}</span>
              <span className="shrink-0 text-sm text-ink-tertiary">/{r.slug}</span>
            </button>
          ))
        }
      </Popover>
    </div>
  )
}

/**
 * The chats here, to switch to another one: a clock at the top left of the panel that opens
 * them by day, newest first, the open one marked (Granola's chat history).
 */
function ChatHistory({
  chats,
  current,
  label,
  onPick
}: {
  chats: Chat[]
  current: string
  label: string
  onPick: (id: string) => void
}) {
  const answering = useStore((s) => s.chatStreams)
  return (
    <Popover
      className="w-80 p-1.5!"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          title={label}
          aria-label={label}
          onClick={toggle}
          className={`flex h-8 cursor-default items-center gap-1 rounded-full px-2.5 text-ink-secondary hover:bg-fill-soft ${open ? 'bg-fill-soft' : ''}`}
        >
          <History size={16} />
          <ChevronDown size={14} />
        </button>
      )}
    >
      {(close) => (
        <div className="max-h-80 overflow-y-auto">
          {groupByDay(chats, (c) => c.updatedAt).map((g) => (
            <section key={g.label}>
              <h3 className="px-2.5 pt-2 pb-1 text-sm font-medium text-ink-tertiary">{g.label}</h3>
              {g.items.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    close()
                    onPick(c.id)
                  }}
                  className={`flex w-full cursor-default items-center gap-2 rounded-lg px-2.5 py-2 text-left text-base text-ink-primary hover:bg-fill-soft ${c.id === current ? 'bg-fill-soft' : ''}`}
                >
                  <span className="min-w-0 flex-1 truncate">{c.title}</span>
                  {answering[c.id] && <GrainSpinner className="size-3.5 shrink-0 text-ink-tertiary" />}
                </button>
              ))}
            </section>
          ))}
        </div>
      )}
    </Popover>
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

/** The wait for an answer: the grain drawing itself, and a word that changes now and then. */
function Thinking({ searching }: { searching: boolean }) {
  const [word, setWord] = useState(THINKING_WORDS[0])
  useEffect(() => {
    const t = setInterval(() => setWord(nextThinkingWord), THINKING_EVERY)
    return () => clearInterval(t)
  }, [])
  const text = searching ? 'Searching your meetings…' : word
  return (
    <div className="flex items-center gap-2.5 text-[14px] text-ink-secondary">
      <GrainThinking className="size-4 text-ink-primary" />
      <span key={text} className="thinking-word">
        <span className="shimmer-text">{text}</span>
      </span>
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
          className="markdown-chat text-[14px] leading-[22px] text-ink-primary"
          dangerouslySetInnerHTML={{ __html: answerHtml(m.content, byRef) }}
        />
      ) : (
        m.streaming && <Thinking searching={scope !== 'note' && !m.read} />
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
          className="inline-flex h-7 max-w-72 cursor-default items-center gap-1.5 rounded-lg border border-hairline bg-surface-elevated px-2 text-sm text-ink-primary hover:bg-fill-soft"
        >
          <FileText size={12} className="shrink-0" />
          <span className="truncate">{noteTitle(n)}</span>
          <span className="shrink-0 text-ink-tertiary">{dayLabel(n.createdAt)}</span>
        </button>
      ))}
    </div>
  )
}
