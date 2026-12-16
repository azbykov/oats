import { ChevronLeft, Copy, FileText, Folder, MessageSquare, MoreHorizontal, Pencil, SquareSlash, Trash2, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type { Chat, ChatScope, Recipe } from '../../../common/types'
import { chatMarkdown, chatSource, chatsFor, lastAnswerLine, recipePrompt, sendChat } from '../lib/chat'
import { groupByDay, timeLabel } from '../lib/format'
import { pickStartLine } from '../lib/startLines'
import { useStore } from '../lib/store'
import { ChatBar, ChatFeed, ChatInput, TruncatedNote } from './ChatPanel'
import { GrainSpinner } from './Logo'
import { NewNoteButton } from './NewNoteButton'
import { Button, Chip, IconButton, MenuItem, Popover } from './ui'

// Chats in the sidebar (docs/chats.md): every saved chat, newest activity first, and one chat
// opened across the main area. The panel over a note or folder shows the same chats.

/** Asks first: a deleted chat is gone for good, there is no trash for chats. */
function confirmDelete(chat: Chat) {
  if (!confirm(`Delete “${chat.title}”? This can’t be undone.`)) return false
  useStore.getState().deleteChat(chat.id)
  return true
}

function ScopeIcon({ scope, size }: { scope: ChatScope; size: number }) {
  if (scope === 'note') return <FileText size={size} />
  if (scope === 'folder') return <Folder size={size} />
  return <MessageSquare size={size} />
}

/** The title, as text or, while renaming, as a field: Enter or leaving it saves, Escape cancels. */
function ChatTitle({
  chat,
  setEditing,
  className
}: {
  chat: Chat
  setEditing: (on: boolean) => void
  className: string
}) {
  const [draft, setDraft] = useState(chat.title)
  const cancelled = useRef(false)
  const save = () => {
    const title = draft.replace(/\s+/g, ' ').trim()
    if (!cancelled.current && title && title !== chat.title) useStore.getState().updateChat(chat.id, { title })
    cancelled.current = false
    setEditing(false)
  }
  return (
    <input
      autoFocus
      value={draft}
      aria-label="Chat title"
      onFocus={(e) => e.target.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          cancelled.current = true
          e.currentTarget.blur()
        }
      }}
      className={`min-w-0 flex-1 bg-transparent outline-none ${className}`}
    />
  )
}

function ChatRow({ chat }: { chat: Chat }) {
  const navigate = useStore((s) => s.navigate)
  const notes = useStore((s) => s.data!.notes)
  const folders = useStore((s) => s.data!.folders)
  const source = chatSource(chat, { notes, folders })
  const answering = useStore((s) => !!s.chatStreams[chat.id])
  const [editing, setEditing] = useState(false)
  const line = lastAnswerLine(chat)

  return (
    <div className="group relative">
      <div
        role="button"
        tabIndex={0}
        onClick={() => !editing && navigate({ view: 'chat', id: chat.id })}
        onKeyDown={(e) => e.key === 'Enter' && !editing && navigate({ view: 'chat', id: chat.id })}
        className="flex w-full cursor-default items-center gap-3 rounded-xl px-3 py-2.5 text-left group-hover:bg-fill-soft"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-fill-soft text-ink-tertiary">
          {answering ? <GrainSpinner className="size-4" /> : <ScopeIcon scope={chat.scope} size={15} />}
        </span>
        <span className="min-w-0 flex-1">
          {editing ? (
            <span className="flex">
              <ChatTitle chat={chat} setEditing={setEditing} className="text-[14px] text-ink-primary" />
            </span>
          ) : (
            <span className="block truncate text-[14px] text-ink-primary">{chat.title}</span>
          )}
          <span className="flex items-center gap-1.5 truncate text-[12px] text-ink-tertiary">
            {chat.scope !== 'all' && (
              <span
                className={`shrink-0 rounded bg-fill-soft px-1.5 py-px text-[11px] ${source.gone ? 'text-ink-tertiary' : 'text-ink-secondary'}`}
              >
                {source.name}
              </span>
            )}
            <span className="truncate">{answering ? 'Answering…' : line}</span>
          </span>
        </span>
        {/* The menu takes the time's place on hover. */}
        <span className="shrink-0 text-[12px] text-ink-tertiary tabular-nums group-hover:invisible">
          {timeLabel(chat.updatedAt)}
        </span>
      </div>
      <div className="absolute top-1/2 right-2 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
        <Popover
          align="right"
          trigger={({ toggle }) => (
            <IconButton label="Chat options" onClick={toggle}>
              <MoreHorizontal size={15} />
            </IconButton>
          )}
        >
          {(close) => (
            <>
              <MenuItem
                onClick={() => {
                  close()
                  setEditing(true)
                }}
              >
                <Pencil size={14} /> Rename
              </MenuItem>
              <MenuItem
                danger
                onClick={() => {
                  close()
                  confirmDelete(chat)
                }}
              >
                <Trash2 size={14} /> Delete
              </MenuItem>
            </>
          )}
        </Popover>
      </div>
    </div>
  )
}

/** Starts a chat across all notes with its first question and opens it. */
function askAll(text: string, recipe: Recipe | undefined, replace: boolean) {
  const id = sendChat({ scope: 'all', text, recipe })
  if (!id) return false
  useStore.getState().navigate({ view: 'chat', id }, { replace })
  return true
}

export function ChatsView({ noteId, folderId }: { noteId?: string; folderId?: string }) {
  const chats = useStore((s) => s.data!.chats)
  const data = useStore((s) => s.data!)
  const navigate = useStore((s) => s.navigate)
  const shown = chatsFor(chats, { noteId, folderId })
  const filter =
    noteId || folderId
      ? chatSource(noteId ? { scope: 'note', noteId } : { scope: 'folder', folderId }, data).name
      : null

  return (
    <div className="relative flex h-full flex-col">
      <header className="drag titlebar-pr flex h-[52px] shrink-0 items-center justify-end">
        <NewNoteButton />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto pb-32">
        <div className="mx-auto w-full max-w-[760px] px-6 pt-3">
          <div className="mb-5 flex items-center gap-3">
            <h1 className="font-display text-h1 font-light tracking-[-0.01em] text-ink-strong">Chats</h1>
            {filter && (
              <Chip onClick={() => navigate({ view: 'chats' }, { replace: true })}>
                {filter}
                <X size={12} aria-label="Show all chats" />
              </Chip>
            )}
          </div>
          {shown.length === 0 ? (
            <p className="px-3 py-8 text-center text-[13px] text-ink-tertiary">
              {filter ? `No chats about “${filter}” yet.` : 'Your chats will show up here. Ask anything about your meetings.'}
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              {groupByDay(shown, (c) => c.updatedAt).map((g) => (
                <section key={g.label}>
                  <h3 className="sticky top-0 z-10 bg-surface px-2.5 pt-1 pb-1.5 text-[11px] font-semibold tracking-[0.12em] text-ink-secondary uppercase">
                    {g.label}
                  </h3>
                  {g.items.map((c) => (
                    <ChatRow key={c.id} chat={c} />
                  ))}
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
      <ChatBar>
        <ChatInput
          placeholder="Ask anything"
          scope="all"
          suggestions={1}
          onSend={(text, recipe) => askAll(text, recipe, false)}
        />
      </ChatBar>
    </div>
  )
}

/**
 * A new chat before its first question: a greeting in light serif with a grey second line
 * (Juro's "Hello.") that changes each time (lib/startLines), then the latest chats to go back to
 * and recipes to start from (Granola).
 */
function ChatStart({ onSend }: { onSend: (text: string, recipe?: Recipe) => boolean }) {
  const name = useStore((s) => s.accounts[0]?.name.split(/\s+/)[0])
  const chats = useStore((s) => s.data!.chats)
  const recipes = useStore((s) => s.data!.recipes)
  const navigate = useStore((s) => s.navigate)
  // A new line each time the screen opens.
  const [line] = useState(() => pickStartLine())
  const recent = [...chats].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 3)
  const chip =
    'inline-flex h-9 max-w-72 cursor-default items-center gap-2 rounded-full border border-hairline bg-surface-elevated px-3.5 text-base text-ink-primary hover:bg-fill-soft'
  return (
    <div className="flex flex-col gap-10 pt-[12vh] pb-8">
      <h1 className="font-display text-[44px] leading-[52px] font-extralight tracking-[-0.01em] text-ink-strong">
        {name ? `Hi ${name}, ask anything.` : 'Ask anything.'}
        <span className="block text-ink-tertiary">{line}</span>
      </h1>
      {recent.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <h2 className="text-[11px] font-semibold tracking-[0.12em] text-ink-secondary uppercase">Recents</h2>
          <div className="flex flex-wrap gap-2">
            {recent.map((c) => (
              <button key={c.id} type="button" className={chip} onClick={() => navigate({ view: 'chat', id: c.id })}>
                <MessageSquare size={14} className="shrink-0 text-ink-secondary" />
                <span className="truncate">{c.title}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {recipes.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <h2 className="text-[11px] font-semibold tracking-[0.12em] text-ink-secondary uppercase">Recipes</h2>
          <div className="flex flex-wrap gap-2">
            {recipes.slice(0, 4).map((r) => (
              <button key={r.id} type="button" title={`/${r.slug}`} className={chip} onClick={() => onSend(recipePrompt(r, 'all'), r)}>
                <SquareSlash size={14} className="shrink-0 text-ink-secondary" />
                <span className="truncate">{r.title}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

/** One chat across the main area; without an id, a new chat across all notes until its first question. */
export function ChatView({ id }: { id?: string }) {
  const chat = useStore((s) => (id ? s.data!.chats.find((c) => c.id === id) : undefined))
  const notes = useStore((s) => s.data!.notes)
  const folders = useStore((s) => s.data!.folders)
  const source = chat ? chatSource(chat, { notes, folders }) : null
  const stream = useStore((s) => (id ? s.chatStreams[id] : undefined))
  const { navigate, back } = useStore.getState()
  const [editing, setEditing] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  // Deleted, here or from the list while open.
  if (id && !chat) return null

  const goToSource = () => {
    if (!chat || !source || source.gone) return
    if (chat.scope === 'note') navigate({ view: 'note', id: chat.noteId! })
    else if (chat.scope === 'folder') navigate({ view: 'folder', id: chat.folderId! })
    else navigate({ view: 'home' })
  }

  const send = (text: string, recipe?: Recipe) => {
    if (!chat) return askAll(text, recipe, true)
    return !!sendChat({ chatId: chat.id, scope: chat.scope, noteId: chat.noteId, folderId: chat.folderId, text, recipe })
  }

  const gone = !!source?.gone

  return (
    <div className="relative flex h-full flex-col">
      <header className="drag titlebar-pr flex h-[52px] shrink-0 items-center justify-between px-3">
        <IconButton label="Back" onClick={back}>
          <ChevronLeft size={18} />
        </IconButton>
        <div className="flex items-center gap-1">
          <NewNoteButton />
          {chat && (
            <Popover
              align="right"
              trigger={({ toggle }) => (
                <IconButton label="Chat options" onClick={toggle}>
                  <MoreHorizontal size={16} />
                </IconButton>
              )}
            >
              {(close) => (
                <>
                  <MenuItem
                    onClick={() => {
                      close()
                      setEditing(true)
                    }}
                  >
                    <Pencil size={14} /> Rename
                  </MenuItem>
                  <MenuItem
                    onClick={() => {
                      close()
                      void navigator.clipboard.writeText(chatMarkdown(chat, useStore.getState().data!.notes))
                    }}
                  >
                    <Copy size={14} /> Copy as Markdown
                  </MenuItem>
                  <MenuItem
                    danger
                    onClick={() => {
                      close()
                      if (confirmDelete(chat)) navigate({ view: 'chats' }, { replace: true })
                    }}
                  >
                    <Trash2 size={14} /> Delete
                  </MenuItem>
                </>
              )}
            </Popover>
          )}
        </div>
      </header>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto pb-40">
        <div className="mx-auto w-full max-w-[760px] px-6 pt-2">
          {!chat && <ChatStart onSend={send} />}
          <div className={chat ? 'mb-6' : 'hidden'}>
            {chat && editing ? (
              <div className="flex">
                <ChatTitle
                  chat={chat}
                  setEditing={setEditing}
                  className="font-display text-h1 font-light tracking-[-0.01em] text-ink-strong"
                />
              </div>
            ) : (
              <h1
                onDoubleClick={() => chat && setEditing(true)}
                className="font-display text-h1 font-light tracking-[-0.01em] text-ink-strong select-text"
              >
                {chat?.title ?? 'New chat'}
              </h1>
            )}
            <Chip
              className={`mt-2 ${gone ? 'text-ink-tertiary' : ''}`}
              onClick={source && !gone ? goToSource : undefined}
            >
              <ScopeIcon scope={chat?.scope ?? 'all'} size={13} />
              {source?.name ?? 'All meetings'}
            </Chip>
          </div>
          {chat && <ChatFeed chat={chat} scroller={scrollRef} />}
        </div>
      </div>
      <ChatBar>
        {gone && (
          <div className="pointer-events-auto mb-3 flex items-center gap-3 text-[13px] text-ink-tertiary">
            {chat?.scope === 'folder' ? 'This folder was deleted' : 'This note was deleted'}
            <Button variant="outline" size="sm" onClick={() => navigate({ view: 'chat' })}>
              Continue in All meetings
            </Button>
          </div>
        )}
        <TruncatedNote chat={chat} className="pointer-events-auto mb-2" />
        <ChatInput
          key={id ?? 'new'}
          scope={chat?.scope ?? 'all'}
          autoFocus={!chat}
          disabled={gone}
          placeholder={gone ? 'This chat can only be read' : chat?.messages.length ? 'Ask a follow-up' : 'Ask anything'}
          answering={stream}
          onSend={send}
        />
      </ChatBar>
    </div>
  )
}
