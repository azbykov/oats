import {
  Folder,
  FolderPlus,
  Home as HomeIcon,
  LayoutTemplate,
  MessageSquarePlus,
  MessagesSquare,
  Search,
  Settings,
  SquarePen,
  UserRound
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Chat } from '../../../common/types'
import { clock, noteTitle, shortAge } from '../lib/format'
import { isMac, shortcut } from '../lib/platform'
import { useStore } from '../lib/store'
import { elapsedMs } from '../lib/transcription'
import { useTicker } from './Transcription'
import { GrainSpinner, Logo } from './Logo'
import { Avatar, DancingBars, IconButton, Kbd } from './ui'
import { SetupCard } from './Setup'
import { UpdateCard } from './UpdateCard'
import { product } from '../lib/product'

function NavItem({
  icon,
  label,
  active,
  onClick,
  trailing
}: {
  icon: ReactNode
  label: string
  active?: boolean
  onClick: () => void
  trailing?: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group flex h-8 w-full cursor-default items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors ${active ? 'bg-fill-soft-hover font-medium text-ink-strong' : 'text-ink-secondary hover:bg-fill-soft hover:text-ink-primary'}`}
    >
      <span className="flex size-4 items-center justify-center">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {trailing}
    </button>
  )
}

/** A chat under Chats: smaller than a nav item, no icon, its age on the right (a spinner while answering). */
function ChatLink({
  chat,
  active,
  answering,
  faded,
  onClick
}: {
  chat: Chat
  active: boolean
  answering: boolean
  faded: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={chat.title}
      className={`flex h-7 w-full cursor-default items-center gap-2 rounded-lg pr-2.5 pl-9 text-left text-[13px] transition-colors ${active ? 'bg-fill-soft-hover text-ink-strong' : `${faded ? 'text-ink-tertiary' : 'text-ink-secondary'} hover:bg-fill-soft hover:text-ink-primary`}`}
    >
      <span className="min-w-0 flex-1 truncate">{chat.title}</span>
      {answering ? (
        <GrainSpinner className="size-3 shrink-0 text-ink-tertiary" />
      ) : (
        <span className="shrink-0 text-[11px] text-ink-tertiary tabular-nums">{shortAge(chat.updatedAt)}</span>
      )}
    </button>
  )
}

/** The latest chats listed under Chats; Chats itself opens all of them. */
const SIDEBAR_CHATS = 5

export function Sidebar() {
  const route = useStore((s) => s.route)
  const folders = useStore((s) => s.data!.folders)
  const chats = useStore((s) => s.data!.chats)
  const answering = useStore((s) => s.chatStreams)
  const notes = useStore((s) => s.data!.notes)
  const recording = useStore((s) => s.recording)
  const level = useStore((s) => s.level)
  const enhancing = useStore((s) => s.enhancing > 0)
  const account = useStore((s) => s.accounts[0])
  const accountCount = useStore((s) => s.accounts.length)
  const { navigate, createNote, createFolder, setSearchOpen } = useStore.getState()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')

  // 'starting' too: loading a local Whisper model can take a while, and the note's pill already counts.
  const live = recording.status === 'recording' || recording.status === 'starting'
  const recordingNote = live ? notes.find((n) => n.id === recording.noteId) : null
  useTicker(!!recordingNote)

  const submitFolder = () => {
    if (name.trim()) {
      const f = createFolder(name.trim())
      navigate({ view: 'folder', id: f.id })
    }
    setName('')
    setAdding(false)
  }

  return (
    <aside className="flex w-60 shrink-0 flex-col">
      <div className={`drag flex h-[52px] items-center justify-between px-3 ${isMac ? 'pl-[92px]' : ''}`}>
        <div className="flex items-center gap-2 font-display text-[16px] font-semibold tracking-tight text-ink-strong">
          {/* no-drag: a drag region swallows the hover that wiggles the logo. */}
          <Logo busy={enhancing} className="no-drag size-5" />
          {product.name}
        </div>
        <IconButton label="New note" onClick={() => navigate({ view: 'note', id: createNote().id })}>
          <SquarePen size={16} />
        </IconButton>
      </div>

      <div className="px-2">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="mb-2 flex h-8 w-full cursor-default items-center gap-2 rounded-lg border border-hairline bg-surface-elevated px-2.5 text-[13px] text-ink-tertiary hover:text-ink-secondary"
        >
          <Search size={14} />
          <span className="flex-1 text-left">Search</span>
          <Kbd>{shortcut('K')}</Kbd>
        </button>

        <NavItem
          icon={<HomeIcon size={15} />}
          label="Home"
          active={route.view === 'home'}
          onClick={() => navigate({ view: 'home' })}
        />
        <NavItem
          icon={<LayoutTemplate size={15} />}
          label="Templates"
          active={route.view === 'templates'}
          onClick={() => navigate({ view: 'templates' })}
        />
        {/* Like Granola's "Chat": the item opens every chat, the latest few sit under it. */}
        <div className="group/chats relative">
          <NavItem
            icon={<MessagesSquare size={15} />}
            label="Chats"
            active={route.view === 'chats'}
            onClick={() => navigate({ view: 'chats' })}
          />
          <IconButton
            label="New chat"
            size="sm"
            className="absolute top-1/2 right-1.5 -translate-y-1/2 opacity-0 group-hover/chats:opacity-100 focus-visible:opacity-100"
            onClick={() => navigate({ view: 'chat' })}
          >
            <MessageSquarePlus size={14} />
          </IconButton>
        </div>
        {chats.slice(0, SIDEBAR_CHATS).map((c, i) => (
          <ChatLink
            key={c.id}
            chat={c}
            active={route.view === 'chat' && route.id === c.id}
            answering={!!answering[c.id]}
            // The last one fades when there are more, a hint that Chats opens them all.
            faded={i === SIDEBAR_CHATS - 1 && chats.length > SIDEBAR_CHATS}
            onClick={() => navigate({ view: 'chat', id: c.id })}
          />
        ))}
      </div>

      <div className="mt-5 flex items-center justify-between px-4 pb-1">
        <span className="text-[11px] font-medium tracking-wide text-ink-tertiary uppercase">Folders</span>
        <IconButton label="New folder" size="sm" onClick={() => setAdding(true)}>
          <FolderPlus size={14} />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2">
        {folders.map((f) => (
          <NavItem
            key={f.id}
            icon={<Folder size={15} />}
            label={f.name}
            active={route.view === 'folder' && route.id === f.id}
            onClick={() => navigate({ view: 'folder', id: f.id })}
            trailing={
              <span className="text-[11px] text-ink-tertiary">
                {notes.filter((n) => n.folderIds.includes(f.id)).length || ''}
              </span>
            }
          />
        ))}
        {adding && (
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={submitFolder}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submitFolder()
              if (e.key === 'Escape') {
                setName('')
                setAdding(false)
              }
            }}
            placeholder="Folder name"
            className="mt-0.5 h-8 w-full rounded-lg border border-hairline bg-fill-input px-2.5 text-[13px] outline-none focus:border-ink-accent"
          />
        )}
        {!folders.length && !adding && (
          <p className="px-2.5 py-1 text-[12px] leading-snug text-ink-tertiary">
            Group notes by project, client or team.
          </p>
        )}
      </div>

      <SetupCard />
      <UpdateCard />

      {recordingNote && (
        <button
          type="button"
          onClick={() => navigate({ view: 'note', id: recordingNote.id })}
          title="Back to the note being transcribed"
          className={`mx-2 mb-2 flex h-10 cursor-default items-center gap-2.5 rounded-xl border px-3 text-left text-[13px] shadow-sm ${route.view === 'note' && route.id === recordingNote.id ? 'border-hairline bg-surface-elevated' : 'border-oats-grass/40 bg-surface-elevated hover:bg-fill-soft'}`}
        >
          <DancingBars active level={level} />
          <span className="min-w-0 flex-1 truncate text-ink-primary">{noteTitle(recordingNote)}</span>
          <span className="shrink-0 text-[12px] text-ink-tertiary tabular-nums">
            {recording.status === 'starting' ? 'Starting…' : clock(elapsedMs())}
          </span>
        </button>
      )}

      <div className="px-2 pb-3">
        <NavItem
          icon={account ? <Avatar name={account.name} src={account.avatarUrl} className="size-5! ring-0!" /> : <UserRound size={15} />}
          label={account ? account.name : 'Connect account'}
          active={route.view === 'settings' && route.tab === 'calendar'}
          onClick={() => navigate({ view: 'settings', tab: 'calendar', setting: 'accounts' })}
          trailing={
            accountCount > 1 ? <span className="text-[11px] text-ink-tertiary">+{accountCount - 1}</span> : undefined
          }
        />
        <NavItem
          icon={<Settings size={15} />}
          label="Settings"
          active={route.view === 'settings' && route.tab !== 'calendar'}
          onClick={() => navigate({ view: 'settings' })}
        />
      </div>
    </aside>
  )
}
