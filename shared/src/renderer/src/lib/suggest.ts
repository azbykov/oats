// "Add to Design?" for a note in no folder, from the user's own past notes; no model, no network
// (docs/agent/folders.md, stage 2).
import type { CalendarEvent, Folder, Note } from '../../../common/types'
import { eventSeriesPart, ruleFor, seriesOf } from './series'

export type FolderSuggestion =
  | { type: 'folder'; folderId: string; reason: 'series' | 'title' | 'people' }
  /** A recurring meeting with no folder yet: make one for the whole series. */
  | { type: 'new-folder'; seriesId: string; name: string; count: number }

export interface SuggestContext {
  notes: Note[]
  folders: Folder[]
  events: CalendarEvent[]
  /** The user's own addresses (signed-in accounts): being at a meeting says nothing about its folder. */
  ownEmails: string[]
  /** Series the user said no to a folder for. */
  declinedSeries: string[]
}

/** What a folder scores for each kind of match with one of its notes; the scores of different kinds add up. */
export const SCORES = { series: 5, title: 3, people: 3 } as const
/** A folder needs at least this much to be suggested. */
const MIN_SCORE = 3
/** A person counts for a folder when at least this share of their other meetings is in it. */
const PEOPLE_SHARE = 0.6
/** Someone at nearly every meeting is the user, whatever their address (once there are enough meetings to tell). */
const EVERYWHERE_SHARE = 0.8
const EVERYWHERE_MIN_NOTES = 5
/** Notes a series needs before a folder of its own is worth it. */
export const SERIES_FOLDER_MIN = 3

const DEFAULT_TITLE = /^(untitled( meeting| event)?|new note)?$/i

/** Lower case, inner spaces collapsed; empty for a title that says nothing. */
function titleKey(title: string) {
  const t = title.trim().toLowerCase().replace(/\s+/g, ' ')
  return DEFAULT_TITLE.test(t) ? '' : t
}

const emails = (n: Note) => n.attendees.map((a) => a.email?.trim().toLowerCase()).filter((e): e is string => !!e)

const inSeries = (n: Note, seriesId: string) =>
  n.seriesId === seriesId || (!!n.calendarEventId && eventSeriesPart(n.calendarEventId) === seriesId)

/** The folder name for a series: its title without "Weekly" and the like in front. */
export function seriesFolderName(title: string) {
  const t = title.trim().replace(/^(weekly|daily|monthly|bi-?weekly|еженедельн\S*|ежедневн\S*|ежемесячн\S*)\s+/i, '')
  const name = t.trim() || title.trim()
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : 'Meeting series'
}

export function suggestFolder(note: Note, ctx: SuggestContext): FolderSuggestion | null {
  if (note.folderIds.length || note.deletedAt) return null
  const others = ctx.notes.filter((n) => n.id !== note.id && !n.deletedAt)
  const seriesId = seriesOf(note, ctx.notes, ctx.events)
  // Titles are compared between calendar meetings only: "Zoom call" on two ad-hoc notes means nothing.
  const title = note.calendarEventId ? titleKey(note.title) : ''

  // People whose meetings mostly sit in one folder point to it; the user and everyone-at-everything don't.
  const own = new Set(ctx.ownEmails.map((e) => e.toLowerCase()))
  const withPeople = others.filter((n) => n.attendees.length)
  const people = [...new Set(emails(note))].filter((e) => {
    if (own.has(e)) return false
    const at = withPeople.filter((n) => emails(n).includes(e)).length
    return !(withPeople.length >= EVERYWHERE_MIN_NOTES && at / withPeople.length >= EVERYWHERE_SHARE)
  })
  const peopleNotes = new Map(people.map((e) => [e, others.filter((n) => emails(n).includes(e))]))

  const scored = ctx.folders.map((f) => {
    const inFolder = others.filter((n) => n.folderIds.includes(f.id))
    const series = !!seriesId && inFolder.some((n) => inSeries(n, seriesId))
    const sameTitle = !!title && inFolder.some((n) => n.calendarEventId && titleKey(n.title) === title)
    const sharedPeople = people.some((e) => {
      const all = peopleNotes.get(e)!
      return all.length > 0 && all.filter((n) => n.folderIds.includes(f.id)).length / all.length >= PEOPLE_SHARE
    })
    const score = (series ? SCORES.series : 0) + (sameTitle ? SCORES.title : 0) + (sharedPeople ? SCORES.people : 0)
    const reason = series ? 'series' : sameTitle ? 'title' : 'people'
    return { folder: f, score, reason } as const
  })
  const best = Math.max(0, ...scored.map((s) => s.score))
  if (best >= MIN_SCORE) {
    const top = scored.filter((s) => s.score === best)
    // A tie says nothing about which one; one the user turned down for this note stays turned down.
    if (top.length > 1 || note.dismissedFolderSuggestions?.includes(top[0].folder.id)) return null
    return { type: 'folder', folderId: top[0].folder.id, reason: top[0].reason }
  }

  if (!seriesId || ctx.declinedSeries.includes(seriesId)) return null
  if (ctx.folders.some((f) => ruleFor(f, seriesId))) return null
  const count = others.filter((n) => inSeries(n, seriesId)).length + 1
  if (count < SERIES_FOLDER_MIN) return null
  return { type: 'new-folder', seriesId, name: seriesFolderName(note.title), count }
}
