import type { Note, TranscriptSegment } from '../../../common/types'
import { speakerName } from './speakers'

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

export function dayLabel(iso: string) {
  const d = new Date(iso)
  const today = new Date()
  const yesterday = new Date(today.getTime() - 86_400_000)
  if (sameDay(d, today)) return 'Today'
  if (sameDay(d, yesterday)) return 'Yesterday'
  const opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }
  if (d.getFullYear() !== today.getFullYear()) opts.year = 'numeric'
  return d.toLocaleDateString(undefined, opts)
}

/** How long ago, as short as it gets: "now", "5m", "3h", "5d", "2w", "1mo", "1y". */
export function shortAge(iso: string, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000))
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d`
  if (days < 30) return `${Math.floor(days / 7)}w`
  if (days < 365) return `${Math.floor(days / 30)}mo`
  return `${Math.floor(days / 365)}y`
}

export const timeLabel = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

export const fullDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })

/** Midnights since then: 1 is yesterday, however few hours ago. */
export function daysSince(iso: string, now = new Date()) {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  return Math.max(0, Math.round((day(now) - day(new Date(iso))) / 86_400_000))
}

export function clock(ms: number) {
  const s = Math.floor(ms / 1000)
  const m = Math.floor(s / 60)
  const h = Math.floor(m / 60)
  const pad = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m % 60)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`
}

/** Joins consecutive finals from the same voice into readable lines. */
export function mergeTranscript(segments: TranscriptSegment[]): TranscriptSegment[] {
  const out: TranscriptSegment[] = []
  for (const seg of segments) {
    const last = out.at(-1)
    if (
      last &&
      last.speaker === seg.speaker &&
      last.speakerId === seg.speakerId &&
      seg.start - last.end < 4000 &&
      last.text.length < 400
    ) {
      out[out.length - 1] = { ...last, text: `${last.text} ${seg.text}`, end: seg.end }
    } else {
      out.push(seg)
    }
  }
  return out
}

export function transcriptText(note: Pick<Note, 'transcript' | 'speakers'>) {
  return mergeTranscript(note.transcript)
    .map((s) => `[${clock(s.start)}] ${speakerName(s, note.speakers)}: ${s.text}`)
    .join('\n')
}

/** Consecutive items under "Today", "Yesterday" or a date; they come sorted, newest first. */
export function groupByDay<T extends { createdAt: string }>(items: T[], at: (t: T) => string = (t) => t.createdAt) {
  const groups: { label: string; items: T[] }[] = []
  for (const n of items) {
    const label = dayLabel(at(n))
    const g = groups.at(-1)
    if (g && g.label === label) g.items.push(n)
    else groups.push({ label, items: [n] })
  }
  return groups
}

export function noteTitle(n: Pick<Note, 'title'>) {
  return n.title.trim() || 'New note'
}
