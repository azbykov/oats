import type { CalendarEvent, Settings } from '../../../common/types'

// Which calendar events count as meetings to show: in Coming up and in the menu bar.

/** Nobody invited and nothing to join: focus time, a reminder, a trip. */
export const isSolo = (e: CalendarEvent) => e.attendees.length === 0 && !e.url

export function upcomingEvents(events: CalendarEvent[], settings: Pick<Settings, 'showSoloEvents'>, now = Date.now()) {
  return events.filter((e) => new Date(e.end).getTime() > now && (settings.showSoloEvents || !isSolo(e)))
}

const MENU_BAR_AHEAD = 12 * 60 * 60_000
const MENU_BAR_TITLE = 24

/** "Standup · in 12 min", "Standup · now", or null when nothing starts in the next 12 hours. */
export function menuBarText(events: CalendarEvent[], settings: Pick<Settings, 'showSoloEvents'>, now = Date.now()) {
  const next = upcomingEvents(events, settings, now)
    .filter((e) => !e.allDay && new Date(e.start).getTime() - now < MENU_BAR_AHEAD)
    .sort((a, b) => a.start.localeCompare(b.start))[0]
  if (!next) return null
  const title = [...next.title].length > MENU_BAR_TITLE ? `${[...next.title].slice(0, MENU_BAR_TITLE - 1).join('')}…` : next.title
  const minutes = Math.ceil((new Date(next.start).getTime() - now) / 60_000)
  if (minutes <= 0) return `${title} · now`
  if (minutes < 60) return `${title} · in ${minutes} min`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${title} · in ${h} h${m ? ` ${m} min` : ''}`
}
