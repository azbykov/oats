import { ChevronLeft, Folder, MoreHorizontal, Repeat, Trash2 } from 'lucide-react'
import { useStore } from '../lib/store'
import { ChatDock } from './ChatPanel'
import { NewNoteButton } from './NewNoteButton'
import { NoteList } from './NoteList'
import { Button, IconButton, MenuItem, Popover } from './ui'

export function FolderView({ id }: { id: string }) {
  const folder = useStore((s) => s.data!.folders.find((f) => f.id === id))
  const notes = useStore((s) => s.data!.notes)
  const { renameFolder, deleteFolder, removeSeriesRule, navigate, back } = useStore.getState()

  if (!folder) return null
  const inFolder = notes
    .filter((n) => n.folderIds.includes(id))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  return (
    <div className="relative flex h-full flex-col">
      <header className="drag titlebar-pr flex h-[52px] shrink-0 items-center justify-between px-3">
        <IconButton label="Back" onClick={back}>
          <ChevronLeft size={18} />
        </IconButton>
        <div className="flex items-center gap-1">
          <NewNoteButton folderId={id} />
          <Popover
            align="right"
            trigger={({ toggle }) => (
              <IconButton label="Folder options" onClick={toggle}>
                <MoreHorizontal size={16} />
              </IconButton>
            )}
          >
            {(close) => (
              <MenuItem
                danger
                onClick={() => {
                  close()
                  if (confirm(`Delete folder “${folder.name}”? Notes inside are kept.`)) {
                    deleteFolder(id)
                    navigate({ view: 'home' })
                  }
                }}
              >
                <Trash2 size={14} /> Delete folder
              </MenuItem>
            )}
          </Popover>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto pb-32">
        <div className="mx-auto w-full max-w-2xl px-6 pt-4">
          <div className="mb-6 flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-fill-soft text-ink-secondary">
              <Folder size={18} />
            </span>
            <input
              value={folder.name}
              onChange={(e) => renameFolder(id, e.target.value)}
              className="min-w-0 flex-1 bg-transparent font-display text-h1 font-light tracking-[-0.01em] text-ink-strong outline-none"
            />
          </div>
          {!!folder.seriesRules?.length && (
            <section className="mb-6">
              <div className="mb-1 text-[11px] font-medium tracking-wide text-ink-tertiary uppercase">Recurring meetings</div>
              <p className="mb-2 text-[13px] text-ink-tertiary">New notes of these meetings are added here by themselves.</p>
              {folder.seriesRules.map((r) => (
                <div key={r.seriesId} className="flex items-center gap-2 rounded-lg py-1 text-[13px] text-ink-primary">
                  <Repeat size={14} className="shrink-0 text-ink-tertiary" />
                  <span className="min-w-0 flex-1 truncate">{r.title}</span>
                  <Button variant="ghost" size="sm" onClick={() => removeSeriesRule(id, r.seriesId)}>
                    Turn off
                  </Button>
                </div>
              ))}
            </section>
          )}
          <NoteList notes={inFolder} empty="No notes in this folder yet. Add one from a note’s “Add to folder” menu." />
        </div>
      </div>
      <ChatDock scope="folder" folderId={id} />
    </div>
  )
}
