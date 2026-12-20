// The model's folder for a meeting that past notes couldn't place (docs/agent/folders.md, stage 3):
// asked once per note, after its notes are first written.
import type { AppData, CalendarEvent, FolderRequest, Note } from '../../../common/types'
import { fullDate, transcriptText } from './format'
import { useStore } from './store'
import { suggestFolder } from './suggest'

/** How much of the notes the model reads: enough to tell what the meeting was about. */
export const SUMMARY_CHARS = 4000
const RECENT_TITLES = 5

const domainOf = (email?: string) => email?.trim().toLowerCase().split('@')[1] || ''

/** The meeting as the model sees it: no names of people, only where they mail from. */
export function folderRequest(note: Note, data: AppData): FolderRequest {
  const panel = note.panels.at(-1)?.markdown.trim()
  const summary = panel || note.notesMarkdown.trim() || transcriptText(note)
  const live = data.notes.filter((n) => !n.deletedAt && n.id !== note.id)
  return {
    title: note.title,
    date: fullDate(note.createdAt),
    domains: [...new Set(note.attendees.map((a) => domainOf(a.email)).filter(Boolean))],
    summary: summary.slice(0, SUMMARY_CHARS),
    folders: data.folders.map((f) => ({
      id: f.id,
      name: f.name,
      recent: live
        .filter((n) => n.folderIds.includes(f.id))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, RECENT_TITLES)
        .map((n) => n.title.trim() || 'Untitled')
    }))
  }
}

/** Only a note in no folder, never asked before, that the user's past notes couldn't place. */
export function shouldClassify(note: Note, data: AppData, events: CalendarEvent[], ownEmails: string[]) {
  if (!data.settings.suggestFolders || note.classification || note.folderIds.length || note.deletedAt) return false
  if (!data.folders.length) return false
  const ctx = { notes: data.notes, folders: data.folders, events, ownEmails, declinedSeries: data.settings.declinedSeriesFolders }
  return !suggestFolder(note, ctx)
}

const asking = new Set<string>()

/** Asks the model about the note if it should be asked; quietly gives up on any error. */
export async function classifyNote(noteId: string) {
  const s = useStore.getState()
  const note = s.data?.notes.find((n) => n.id === noteId)
  if (!s.data || !note || asking.has(noteId)) return
  if (!shouldClassify(note, s.data, s.events, s.accounts.map((a) => a.email))) return
  asking.add(noteId)
  try {
    const verdict = await window.oats.classifyNote(folderRequest(note, s.data))
    if (verdict) useStore.getState().setClassification(noteId, { ...verdict, at: new Date().toISOString(), status: 'pending' })
  } catch (err) {
    console.warn('Folder suggestion failed:', err)
  } finally {
    asking.delete(noteId)
  }
}
