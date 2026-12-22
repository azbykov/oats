import {
  CalendarDays,
  Check,
  ChevronLeft,
  Copy,
  Download,
  ExternalLink,
  EyeOff,
  FileText,
  Folder,
  FolderPlus,
  FolderInput,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  RefreshCw,
  Repeat,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Note, NotionPageRef, Template } from '../../../common/types'
import { errorMessage } from './Accounts'
import { streamEnhance, UnhiddenError } from '../lib/ai'
import { dayLabel, daysSince, fullDate, noteTitle, timeLabel, transcriptText } from '../lib/format'
import { htmlToMarkdown, markAuthorship, markdownToHtml } from '../lib/markdown'
import { openSent, wordsToAsk } from '../lib/hidden'
import { isMac } from '../lib/platform'
import { product } from '../lib/product'
import { stopTranscription } from '../lib/transcription'
import { ruleFor } from '../lib/series'
import { classifyNote } from '../lib/classify'
import { suggestFolder } from '../lib/suggest'
import { uid, useNote, useStore } from '../lib/store'
import { ChatDock } from './ChatPanel'
import { FindField } from './FindField'
import { GrainSpinner } from './Logo'
import { NoteEditor } from './NoteEditor'
import { UnhiddenActions, UnsureNamesBar } from './UnsureNames'
import { TranscribePill, TranscriptDrawer } from './Transcription'
import { Avatar, Button, Chip, IconButton, MenuItem, MenuLabel, Popover } from './ui'

function TitleInput({ note }: { note: Note }) {
  const updateNote = useStore((s) => s.updateNote)
  const ref = useRef<HTMLTextAreaElement>(null)
  return (
    <textarea
      ref={ref}
      rows={1}
      value={note.title}
      placeholder="New note"
      onChange={(e) => updateNote(note.id, { title: e.target.value.replace(/\n/g, ' ') })}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          ;(document.querySelector('.prose-oats') as HTMLElement | null)?.focus()
        }
      }}
      className="field-sizing-content w-full resize-none bg-transparent font-display text-h1 font-light tracking-[-0.01em] text-ink-strong outline-none placeholder:text-ink-tertiary"
    />
  )
}

function FolderPicker({ note }: { note: Note }) {
  const folders = useStore((s) => s.data!.folders)
  const { toggleNoteFolder, createFolder } = useStore.getState()
  const [name, setName] = useState('')
  return (
    <Popover
      align="right"
      trigger={({ toggle }) => (
        <Button variant="ghost" size="sm" onClick={toggle}>
          <FolderPlus size={14} /> {note.folderIds.length ? 'Folders' : 'Add to folder'}
        </Button>
      )}
    >
      {() => (
        <>
          <MenuLabel>Folders</MenuLabel>
          {folders.map((f) => (
            <MenuItem key={f.id} onClick={() => toggleNoteFolder(note.id, f.id)}>
              <Folder size={14} className="text-ink-tertiary" />
              <span className="flex-1">{f.name}</span>
              {note.folderIds.includes(f.id) && <Check size={14} className="text-ink-accent" />}
            </MenuItem>
          ))}
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && name.trim()) {
                const f = createFolder(name.trim())
                toggleNoteFolder(note.id, f.id)
                setName('')
              }
            }}
            placeholder="New folder…"
            className="mt-1 h-8 w-full rounded-lg border border-hairline bg-fill-input px-2.5 text-[13px] outline-none"
          />
        </>
      )}
    </Popover>
  )
}

/** "Put the next meetings of this series here?" right after a note of a recurring meeting went into a folder. */
function SeriesOfferBar({ note }: { note: Note }) {
  const offer = useStore((s) => (s.seriesOffer?.noteId === note.id ? s.seriesOffer : null))
  const folder = useStore((s) => (offer ? s.data!.folders.find((f) => f.id === offer.folderId) : undefined))
  const answer = useStore((s) => s.answerSeriesOffer)
  if (!offer || !folder) return null
  return (
    <div className="mb-6 flex items-center gap-3 rounded-xl border border-hairline bg-surface-elevated px-3 py-2">
      <Repeat size={14} className="shrink-0 text-ink-tertiary" />
      <span className="min-w-0 flex-1 text-[13px] text-ink-secondary">
        Put the next meetings of this series into <span className="font-medium text-ink-primary">{folder.name}</span> too?
      </span>
      <Button variant="ghost" size="sm" onClick={() => answer(false)}>
        No
      </Button>
      <Button variant="soft" size="sm" onClick={() => answer(true)}>
        Yes
      </Button>
    </div>
  )
}

const SUGGESTION_REASON = {
  series: 'Another meeting of this series is there',
  title: 'A meeting with the same title is there',
  people: 'Most meetings with these people are there'
} as const

/** "Add to Design?" for a note in no folder, worked out from past notes (lib/suggest.ts). */
function FolderSuggestionBar({ note, recording }: { note: Note; recording: boolean }) {
  const enabled = useStore((s) => s.data!.settings.suggestFolders)
  const declinedSeries = useStore((s) => s.data!.settings.declinedSeriesFolders)
  const notes = useStore((s) => s.data!.notes)
  const folders = useStore((s) => s.data!.folders)
  const events = useStore((s) => s.events)
  const accounts = useStore((s) => s.accounts)
  const offering = useStore((s) => s.seriesOffer?.noteId === note.id)
  // Not while it is being recorded: every new transcript line would redo the sums, and it can wait.
  const suggestion = useMemo(
    () =>
      enabled && !recording && !offering
        ? suggestFolder(note, { notes, folders, events, ownEmails: accounts.map((a) => a.email), declinedSeries })
        : null,
    [enabled, recording, offering, note, notes, folders, events, accounts, declinedSeries]
  )
  if (!suggestion) return enabled && !recording && !offering ? <ModelFolderBar note={note} /> : null
  const { toggleNoteFolder, dismissFolderSuggestion, createSeriesFolder, declineSeriesFolder } = useStore.getState()

  if (suggestion.type === 'new-folder') {
    return (
      <div className="mb-6 flex items-center gap-3 rounded-xl border border-hairline bg-surface-elevated px-3 py-2">
        <FolderInput size={14} className="shrink-0 text-ink-tertiary" />
        <span className="min-w-0 flex-1 text-[13px] text-ink-secondary">
          Make a folder <span className="font-medium text-ink-primary">{suggestion.name}</span> for this recurring meeting?
          <span className="text-ink-tertiary"> Its {suggestion.count} notes and the next ones go in.</span>
        </span>
        <Button variant="ghost" size="sm" onClick={() => declineSeriesFolder(suggestion.seriesId)}>
          No
        </Button>
        <Button variant="soft" size="sm" onClick={() => createSeriesFolder(suggestion.seriesId, suggestion.name)}>
          Make folder
        </Button>
      </div>
    )
  }
  const folder = folders.find((f) => f.id === suggestion.folderId)
  if (!folder) return null
  return (
    <div className="mb-6 flex items-center gap-3 rounded-xl border border-hairline bg-surface-elevated px-3 py-2">
      <FolderInput size={14} className="shrink-0 text-ink-tertiary" />
      <span className="min-w-0 flex-1 text-[13px] text-ink-secondary">
        Add to <span className="font-medium text-ink-primary">{folder.name}</span>?
        <span className="text-ink-tertiary"> {SUGGESTION_REASON[suggestion.reason]}.</span>
      </span>
      <Button variant="ghost" size="sm" onClick={() => dismissFolderSuggestion(note.id, folder.id)}>
        No
      </Button>
      <Button variant="soft" size="sm" onClick={() => toggleNoteFolder(note.id, folder.id)}>
        Add
      </Button>
    </div>
  )
}

/** The model's folder for the note (lib/classify.ts), when past notes had none to offer. */
function ModelFolderBar({ note }: { note: Note }) {
  const folders = useStore((s) => s.data!.folders)
  const answer = useStore((s) => s.answerClassification)
  const c = note.classification
  if (!c || c.status !== 'pending' || note.folderIds.length) return null
  const folder = c.folderId ? folders.find((f) => f.id === c.folderId) : undefined
  if (c.folderId && (!folder || note.dismissedFolderSuggestions?.includes(c.folderId))) return null
  if (!folder && !c.newFolder) return null
  return (
    <div className="mb-6 flex items-center gap-3 rounded-xl border border-hairline bg-surface-elevated px-3 py-2">
      <Sparkles size={14} className="shrink-0 text-ink-tertiary" />
      <span className="min-w-0 flex-1 text-[13px] text-ink-secondary">
        {folder ? 'Add to ' : 'Make a folder '}
        <span className="font-medium text-ink-primary">{folder ? folder.name : c.newFolder}</span>
        {folder ? '?' : ' for this meeting?'}
        {c.reason && <span className="text-ink-tertiary"> {c.reason.replace(/\.?$/, '.')}</span>}
      </span>
      <Button variant="ghost" size="sm" onClick={() => answer(note.id, false)}>
        No
      </Button>
      <Button variant="soft" size="sm" onClick={() => answer(note.id, true)}>
        {folder ? 'Add' : 'Make folder'}
      </Button>
    </div>
  )
}

function AttendeesChip({ note }: { note: Note }) {
  const updateNote = useStore((s) => s.updateNote)
  const [name, setName] = useState('')
  return (
    <Popover
      trigger={({ toggle }) => (
        <Chip onClick={toggle}>
          {note.attendees.length ? (
            <>
              <span className="flex -space-x-1.5">
                {note.attendees.slice(0, 3).map((a) => (
                  <Avatar key={a.email ?? a.name} name={a.name} className="size-5 text-[9px]" />
                ))}
              </span>
              {note.attendees.length === 1 ? note.attendees[0].name : `${note.attendees.length} people`}
            </>
          ) : (
            <>
              <Users size={13} /> Add people
            </>
          )}
        </Chip>
      )}
    >
      {() => (
        <div className="w-64">
          <MenuLabel>Participants</MenuLabel>
          {note.attendees.map((a, i) => (
            <div key={i} className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px]">
              <Avatar name={a.name} className="size-5 text-[9px]" />
              <span className="min-w-0 flex-1 truncate">{a.name}</span>
              <IconButton
                label="Remove"
                size="sm"
                onClick={() => updateNote(note.id, { attendees: note.attendees.filter((_, j) => j !== i) })}
              >
                <X size={12} />
              </IconButton>
            </div>
          ))}
          <div className="mt-1 flex items-center gap-1.5 px-1">
            <UserPlus size={14} className="text-ink-tertiary" />
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && name.trim()) {
                  updateNote(note.id, { attendees: [...note.attendees, { name: name.trim() }] })
                  setName('')
                }
              }}
              placeholder="Name or email"
              className="h-8 flex-1 rounded-lg bg-transparent px-1.5 text-[13px] outline-none"
            />
          </div>
        </div>
      )}
    </Popover>
  )
}

function TemplateMenu({
  templates,
  label,
  onPick,
  icon,
  side = 'top',
  align = 'left'
}: {
  templates: Template[]
  label: string
  onPick: (t: Template) => void
  icon: ReactNode
  side?: 'top' | 'bottom'
  align?: 'left' | 'right'
}) {
  return (
    <Popover
      side={side}
      align={align}
      className="max-h-[60vh] overflow-y-auto"
      trigger={({ toggle }) => (
        <Button variant="ghost" size="sm" onClick={toggle}>
          {icon} {label}
        </Button>
      )}
    >
      {(close) => (
        <div className="w-64">
          <MenuLabel>Templates</MenuLabel>
          {templates.map((t) => (
            <MenuItem
              key={t.id}
              onClick={() => {
                close()
                onPick(t)
              }}
            >
              <span className="flex min-w-0 flex-col">
                <span>{t.title}</span>
                <span className="truncate text-[11px] text-ink-tertiary">{t.description}</span>
              </span>
            </MenuItem>
          ))}
        </div>
      )}
    </Popover>
  )
}

/** Asks before deleting generated notes the user has edited. */
/** The note's page in Notion and saving to it; "Saved" shows for a few seconds after a save. */
function useNotion(noteId: string) {
  const integration = useStore((s) => s.integrations.find((i) => i.provider === 'notion'))
  // Never true in an app without Notion: no integrations are loaded there.
  const connected = !!integration
  const [page, setPage] = useState<NotionPageRef | null>(null)
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  useEffect(() => {
    setPage(null)
    setJustSaved(false)
    if (!connected) return
    let live = true
    window.oats.notionPage(noteId).then((p) => live && setPage(p))
    return () => {
      live = false
    }
  }, [noteId, connected])
  useEffect(() => {
    if (!justSaved) return
    const t = window.setTimeout(() => setJustSaved(false), 4000)
    return () => window.clearTimeout(t)
  }, [justSaved])
  const save = async (req: Parameters<typeof window.oats.saveToNotion>[0]) => {
    if (saving) return
    setSaving(true)
    setJustSaved(false)
    try {
      setPage(await window.oats.saveToNotion(req))
      setJustSaved(true)
    } finally {
      setSaving(false)
    }
  }
  return { connected, ready: !!integration?.target, page, saving, justSaved, save }
}

function EditedWarning({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  return (
    <div
      className="absolute inset-0 z-40 flex items-center justify-center bg-black/20"
      onMouseDown={(e) => e.target === e.currentTarget && onCancel()}
      onKeyDown={(e) => e.key === 'Escape' && onCancel()}
    >
      <div className="w-[380px] rounded-2xl border border-hairline bg-surface-elevated p-5 shadow-xl">
        <div className="text-[15px] font-medium text-ink-strong">You’ve edited these notes</div>
        <p className="mt-1.5 text-[13px] leading-relaxed text-ink-secondary">
          Deleting them also deletes your changes. This can’t be undone.
        </p>
        <div className="mt-4 flex justify-end gap-1.5">
          <Button variant="ghost" onClick={onCancel} autoFocus>
            Cancel
          </Button>
          <Button variant="danger" onClick={onConfirm}>
            Delete
          </Button>
        </div>
      </div>
    </div>
  )
}

export function NoteView({ id }: { id: string }) {
  const note = useNote(id)
  const templates = useStore((s) => s.data!.templates)
  const isRecordingThis = useStore((s) => s.recording.noteId === id && s.recording.status === 'recording')
  const focusMode = useStore((s) => s.focusMode)
  const setFocusMode = useStore((s) => s.setFocusMode)
  const { updateNote, addPanel, updatePanel, removePanel, deleteNote, navigate, back, trackEnhancing } =
    useStore.getState()

  const [view, setView] = useState<string>(() => note?.panels.at(-1)?.id ?? 'mine')
  const [showTranscript, setShowTranscript] = useState(false)
  const [generating, setGenerating] = useState<{ panelId: string; text: string; abort: () => void } | null>(null)
  const [error, setError] = useState<string | null>(null)
  // A word that could not be hidden from the model, and what to generate once the user decides on it.
  const [unhidden, setUnhidden] = useState<{ word: string; template: Template } | null>(null)
  // Words that look like names, shown before the session is sent.
  const [unsure, setUnsure] = useState<{ words: string[]; template: Template } | null>(null)
  const checking = useRef(false)
  const [copied, setCopied] = useState(false)
  // A generated tab the user edited, waiting for them to confirm deleting it.
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const notion = useNotion(id)
  // Find in the note (⌘F): open, and bumped by every ⌘F to put the caret back in the field.
  const [findOpen, setFindOpen] = useState(false)
  const [findFocus, setFindFocus] = useState(0)
  const body = useRef<HTMLDivElement>(null)
  const findLayer = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // By the key's place, so ⌘F works on any keyboard layout; ⌘⇧F is focus mode.
      if (e.code !== 'KeyF' || !(isMac ? e.metaKey : e.ctrlKey) || e.shiftKey || e.altKey) return
      e.preventDefault()
      setFindOpen(true)
      setFindFocus((n) => n + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const onNotesChange = useCallback(
    (html: string) => updateNote(id, { notesHtml: html, notesMarkdown: htmlToMarkdown(html) }),
    [id, updateNote]
  )

  if (!note) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-ink-tertiary">
        <div className="drag absolute inset-x-0 top-0 h-[52px]" />
        This note was deleted.
        <Button onClick={() => navigate({ view: 'home' })}>Go home</Button>
      </div>
    )
  }

  const panel = note.panels.find((p) => p.id === view)
  const mine = !panel

  /** `asked`: the user has just been shown the words that look like names. */
  const generate = async (template: Template, asked = false) => {
    if (generating || checking.current) return
    if (isRecordingThis) stopTranscription()
    setError(null)
    setUnhidden(null)
    setUnsure(null)
    if (!asked) {
      const now = useStore.getState().data!.notes.find((n) => n.id === id)!
      checking.current = true
      try {
        const words = await wordsToAsk([now.title, now.notesMarkdown, transcriptText(now)])
        if (words.length) return setUnsure({ words, template })
      } catch (err) {
        return setError(errorMessage(err))
      } finally {
        checking.current = false
      }
    }
    const panelId = uid()
    const current = useStore.getState().data!.notes.find((n) => n.id === id)!
    addPanel(id, { id: panelId, templateId: template.id, title: template.title, markdown: '', html: '', createdAt: new Date().toISOString() })
    setView(panelId)
    const stream = streamEnhance(
      {
        title: current.title,
        notesMarkdown: current.notesMarkdown,
        transcript: transcriptText(current),
        template,
        attendees: current.attendees,
        date: fullDate(current.createdAt),
        daysAgo: daysSince(current.createdAt),
        needsTitle: !current.title.trim()
      },
      { onDelta: (_d, full) => setGenerating((g) => (g ? { ...g, text: full } : g)) }
    )
    setGenerating({ panelId, text: '', abort: stream.abort })
    trackEnhancing(1)
    try {
      let md = (await stream.promise).trim()
      const titleMatch = /^#\s+(.+)\n/.exec(md)
      if (titleMatch) {
        if (!current.title.trim()) updateNote(id, { title: titleMatch[1].trim() })
        md = md.slice(titleMatch[0].length).trim()
      }
      if (!md) throw new Error('Nothing was generated.')
      updatePanel(id, panelId, { markdown: md, html: markAuthorship(markdownToHtml(md), current.notesMarkdown) })
      // With the notes written, the model can tell which folder the meeting goes in (once per note).
      void classifyNote(id)
    } catch (err) {
      removePanel(id, panelId)
      setView('mine')
      setError(err instanceof Error ? err.message : String(err))
      if (err instanceof UnhiddenError) setUnhidden({ word: err.word, template })
    } finally {
      setGenerating(null)
      trackEnhancing(-1)
    }
  }

  const deletePanel = (panelId: string) => {
    removePanel(note.id, panelId)
    setView('mine')
  }

  /** What is on screen: the open generated tab or the user's own notes. */
  const currentBody = () => (panel ? htmlToMarkdown(panel.html) : note.notesMarkdown)
  const currentMarkdown = () => `# ${noteTitle(note)}\n\n${currentBody()}`
  const saveToNotion = async () => {
    setError(null)
    const folders = useStore.getState().data!.folders
    try {
      await notion.save({
        noteId: note.id,
        title: noteTitle(note),
        date: note.createdAt,
        attendees: note.attendees.map((a) => (a.email ? `${a.name} <${a.email}>` : a.name)),
        folders: folders.filter((f) => note.folderIds.includes(f.id)).map((f) => f.name),
        markdown: currentBody()
      })
    } catch (err) {
      setError(`Couldn’t save to Notion: ${errorMessage(err)}`)
    }
  }
  const copy = async () => {
    await navigator.clipboard.writeText(currentMarkdown())
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  const defaultTemplate = templates.find((t) => t.id === note.templateId) ?? templates[0]
  const canGenerate = note.transcript.length > 0 || note.notesMarkdown.trim().length > 0
  const showGenerate = canGenerate && note.panels.length === 0 && !generating && !isRecordingThis && !unsure
  const streamingHtml =
    generating && generating.panelId === view
      ? markAuthorship(markdownToHtml(generating.text.replace(/^#\s+.+\n/, '')), note.notesMarkdown)
      : null

  return (
    <div className="relative flex h-full flex-col">
      <header
        className={`drag titlebar-pr flex h-[52px] shrink-0 items-center justify-between px-3 transition-opacity duration-300 ${focusMode ? `opacity-0 hover:opacity-100 focus-within:opacity-100 ${isMac ? 'pl-[84px]' : ''}` : ''}`}
      >
        <IconButton label="Back" onClick={back}>
          <ChevronLeft size={18} />
        </IconButton>
        <div className="flex items-center gap-1">
          <IconButton
            label={focusMode ? 'Exit focus mode (Esc)' : 'Focus mode'}
            onClick={() => setFocusMode(!focusMode)}
          >
            {focusMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </IconButton>
          <FolderPicker note={note} />
          {notion.saving && <span className="px-2 text-[12px] text-ink-tertiary">Saving to Notion…</span>}
          {notion.justSaved && notion.page && (
            <Button variant="ghost" size="sm" onClick={() => window.oats.openExternal(notion.page!.url)}>
              <Check size={14} /> Saved to Notion
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={copy}>
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
          </Button>
          <Popover
            align="right"
            trigger={({ toggle }) => (
              <IconButton label="More" onClick={toggle}>
                <MoreHorizontal size={16} />
              </IconButton>
            )}
          >
            {(close) => (
              <>
                <MenuItem
                  onClick={() => {
                    close()
                    window.oats.exportMarkdown(noteTitle(note), currentMarkdown())
                  }}
                >
                  <Download size={14} /> Export as Markdown
                </MenuItem>
                <MenuItem
                  onClick={() => {
                    close()
                    navigator.clipboard.writeText(transcriptText(note))
                  }}
                >
                  <FileText size={14} /> Copy transcript
                </MenuItem>
                {notion.connected && (
                  <MenuItem
                    onClick={() => {
                      close()
                      // Without a database the user picks where notes go first.
                      if (notion.ready) saveToNotion()
                      else navigate({ view: 'settings', tab: 'integrations' })
                    }}
                  >
                    <Upload size={14} /> {notion.page ? 'Update in Notion' : notion.ready ? 'Save to Notion' : 'Save to Notion…'}
                  </MenuItem>
                )}
                {notion.connected && notion.page && (
                  <MenuItem
                    onClick={() => {
                      close()
                      window.oats.openExternal(notion.page!.url)
                    }}
                  >
                    <ExternalLink size={14} /> Open in Notion
                  </MenuItem>
                )}
                {product.features.hidesNames && (
                  <MenuItem
                    onClick={() => {
                      close()
                      openSent()
                    }}
                  >
                    <EyeOff size={14} /> See what was sent
                  </MenuItem>
                )}
                <MenuItem
                  danger
                  onClick={() => {
                    close()
                    if (confirm(`Delete “${noteTitle(note)}”? This can’t be undone.`)) {
                      if (isRecordingThis) stopTranscription()
                      deleteNote(note.id)
                      navigate({ view: 'home' })
                    }
                  }}
                >
                  <Trash2 size={14} /> Delete note
                </MenuItem>
              </>
            )}
          </Popover>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-6 pt-4">
          <TitleInput note={note} />
          <div className="mt-3 mb-6 flex flex-wrap items-center gap-1.5">
            <Chip>
              <CalendarDays size={13} /> {dayLabel(note.createdAt)} · {timeLabel(note.createdAt)}
            </Chip>
            <AttendeesChip note={note} />
            {note.folderIds.map((fid) => {
              const f = useStore.getState().data!.folders.find((x) => x.id === fid)
              // The folder takes this series by itself: its rule is why the note is here.
              const byRule = f && note.seriesId && ruleFor(f, note.seriesId)
              return f ? (
                <Chip key={fid} onClick={() => navigate({ view: 'folder', id: fid })}>
                  {byRule ? <Repeat size={13} /> : <Folder size={13} />} {f.name}
                </Chip>
              ) : null
            })}
          </div>
          <SeriesOfferBar note={note} />
          <FolderSuggestionBar note={note} recording={isRecordingThis} />
          {unsure && (
            <UnsureNamesBar
              key={unsure.words.join()}
              className="mb-6"
              words={unsure.words}
              onDone={() => generate(unsure.template, true)}
              onCancel={() => setUnsure(null)}
            />
          )}

          {(note.panels.length > 0 || generating || findOpen) && (
            <div className="mb-5 flex items-center justify-between gap-2">
              {note.panels.length > 0 || generating ? (
                <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-xl bg-fill-soft p-0.5">
                  <button
                    type="button"
                    onClick={() => setView('mine')}
                    className={`h-7 shrink-0 cursor-default rounded-[10px] px-3 text-[13px] ${mine ? 'bg-surface-elevated font-medium text-ink-strong shadow-sm' : 'text-ink-secondary hover:text-ink-primary'}`}
                  >
                    My notes
                  </button>
                  {note.panels.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setView(p.id)}
                      className={`group flex h-7 shrink-0 cursor-default items-center gap-1.5 rounded-[10px] px-3 text-[13px] ${view === p.id ? 'bg-surface-elevated font-medium text-ink-strong shadow-sm' : 'text-ink-secondary hover:text-ink-primary'}`}
                    >
                      <Sparkles size={12} className="text-ink-accent" /> {p.title}
                      {view === p.id && !generating && (
                        <span
                          role="button"
                          aria-label="Delete generated notes"
                          onClick={(e) => {
                            e.stopPropagation()
                            if (p.edited) setConfirmDelete(p.id)
                            else deletePanel(p.id)
                          }}
                          className="-mr-1 rounded p-0.5 text-ink-tertiary opacity-0 group-hover:opacity-100 hover:bg-fill-soft"
                        >
                          <X size={11} />
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              ) : (
                <span />
              )}
              <div className="flex shrink-0 items-center gap-2">
                <FindField root={body} layer={findLayer} open={findOpen} onOpenChange={setFindOpen} focus={findFocus} />
                {!generating && note.panels.length > 0 && (
                  <TemplateMenu
                    templates={templates}
                    label="Regenerate"
                    icon={<RefreshCw size={13} />}
                    onPick={generate}
                    side="bottom"
                    align="right"
                  />
                )}
              </div>
            </div>
          )}

          <div className="relative isolate">
            {/* Find's marks, drawn under the text (FindField). */}
            <div ref={findLayer} aria-hidden className="pointer-events-none absolute inset-0 -z-10" />
            <div ref={body}>
              {error && (
                <div className="mb-4 rounded-xl border border-hairline bg-fill-soft px-3.5 py-2.5 text-[13px] text-ink-danger">
                  {error}
                  {unhidden && <UnhiddenActions word={unhidden.word} onDone={() => generate(unhidden.template)} />}
                </div>
              )}

              {mine && (
                <NoteEditor
                  key="mine"
                  html={note.notesHtml}
                  placeholder="Write notes…"
                  onChange={onNotesChange}
                  autofocus={!note.notesHtml && !note.title}
                  noteId={note.id}
                />
              )}
              {panel && streamingHtml !== null && (
                <div>
                  <div className="mb-3 flex items-center gap-2 text-[13px] font-medium text-ink-secondary">
                    <GrainSpinner className="size-3.5" />
                    <span className="shimmer-text">Generating notes…</span>
                  </div>
                  <div className="prose-oats pb-40" dangerouslySetInnerHTML={{ __html: streamingHtml }} />
                </div>
              )}
              {panel && streamingHtml === null && (
                <NoteEditor
                  key={panel.id}
                  html={panel.html}
                  placeholder="Generated notes"
                  onChange={(html) => updatePanel(note.id, panel.id, { html, edited: true })}
                  noteId={note.id}
                />
              )}
            </div>
          </div>
        </div>
      </div>

      {showTranscript && <TranscriptDrawer note={note} onClose={() => setShowTranscript(false)} />}

      {confirmDelete && (
        <EditedWarning
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => {
            setConfirmDelete(null)
            deletePanel(confirmDelete)
          }}
        />
      )}

      <ChatDock
        scope="note"
        noteId={note.id}
        suggestions={1}
        leading={<TranscribePill note={note} onToggleTranscript={() => setShowTranscript((v) => !v)} />}
        above={
          showGenerate && (
            <div className="flex items-center gap-1 rounded-full border border-hairline bg-surface-elevated p-1 shadow-lg">
              <Button variant="accent" size="lg" onClick={() => generate(defaultTemplate)}>
                <Sparkles size={16} />
                {note.notesMarkdown.length > 20 ? 'Enhance notes' : 'Generate notes'}
              </Button>
              <TemplateMenu templates={templates} label="Template" icon={null} onPick={generate} />
            </div>
          )
        }
      />
    </div>
  )
}
