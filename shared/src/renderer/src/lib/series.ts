// Folder rules for recurring meetings: "put the next meetings of this series into the folder".
// Pure functions over folders and notes; the store applies them (docs/agent/folders.md, stage 1).
import type { CalendarEvent, Folder, Note, SeriesRule } from '../../../common/types'

/** The series part of a calendar event id (`${uid}:${startMs}`, as ICS, Google and Yandex events have). */
export function eventSeriesPart(calendarEventId: string): string {
  const i = calendarEventId.lastIndexOf(':')
  return i > 0 ? calendarEventId.slice(0, i) : calendarEventId
}

/**
 * The recurring series a note belongs to. Notes made before series were recorded have only the
 * event id: its UID counts as a series once the calendar says so, or once another note has it.
 */
export function seriesOf(note: Note, notes: Note[], events: CalendarEvent[]): string | undefined {
  if (note.seriesId) return note.seriesId
  if (!note.calendarEventId) return undefined
  const uid = eventSeriesPart(note.calendarEventId)
  if (events.some((e) => e.seriesId === uid)) return uid
  const sibling = notes.some(
    (n) => n.id !== note.id && !n.deletedAt && n.calendarEventId && n.calendarEventId !== note.calendarEventId &&
      (n.seriesId === uid || eventSeriesPart(n.calendarEventId) === uid)
  )
  return sibling ? uid : undefined
}

export const ruleFor = (folder: Folder, seriesId: string): SeriesRule | undefined =>
  folder.seriesRules?.find((r) => r.seriesId === seriesId)

/** Folders whose rules take a new note of this calendar event. */
export function ruleFolders(folders: Folder[], event: Pick<CalendarEvent, 'id' | 'seriesId'>): string[] {
  if (!event.seriesId) return []
  return folders.filter((f) => {
    const rule = ruleFor(f, event.seriesId!)
    return rule && !rule.skip.includes(event.id)
  }).map((f) => f.id)
}

/** Whether to ask "put the next meetings here?" after a note of this series went into the folder. */
export function shouldOffer(folder: Folder, seriesId: string): boolean {
  return !ruleFor(folder, seriesId) && !folder.declinedSeries?.includes(seriesId)
}

export function withRule(folder: Folder, seriesId: string, title: string, createdAt: string): Folder {
  if (ruleFor(folder, seriesId)) return folder
  return {
    ...folder,
    seriesRules: [...(folder.seriesRules ?? []), { seriesId, title, skip: [], createdAt }],
    declinedSeries: folder.declinedSeries?.filter((s) => s !== seriesId)
  }
}

export function withoutRule(folder: Folder, seriesId: string): Folder {
  return { ...folder, seriesRules: folder.seriesRules?.filter((r) => r.seriesId !== seriesId) }
}

export function withDeclined(folder: Folder, seriesId: string): Folder {
  if (folder.declinedSeries?.includes(seriesId)) return folder
  return { ...folder, declinedSeries: [...(folder.declinedSeries ?? []), seriesId] }
}

/**
 * A note of the series was taken out of the folder (`skipped`) or put back: the rule leaves that
 * meeting alone from now on, or takes it again.
 */
export function withSkip(folder: Folder, seriesId: string, eventId: string, skipped: boolean): Folder {
  const rule = ruleFor(folder, seriesId)
  if (!rule || rule.skip.includes(eventId) === skipped) return folder
  const skip = skipped ? [...rule.skip, eventId] : rule.skip.filter((id) => id !== eventId)
  return { ...folder, seriesRules: folder.seriesRules!.map((r) => (r === rule ? { ...r, skip } : r)) }
}
