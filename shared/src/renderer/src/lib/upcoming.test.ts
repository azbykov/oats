import { expect, test } from 'vitest'
import type { CalendarEvent } from '../../../common/types'
import { menuBarText, upcomingEvents } from './upcoming'

const now = Date.parse('2026-12-10T09:00:00Z')
const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString()
const event = (title: string, start: number, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: title,
  title,
  start: at(start),
  end: at(start + 30),
  attendees: [{ name: 'Anna', email: 'anna@example.com' }],
  ...extra
})

test('events with nobody invited and no link are left out when asked', () => {
  const events = [event('Standup', 10), event('Focus time', 20, { attendees: [] }), event('Call', 30, { attendees: [], url: 'https://meet.google.com/x' })]
  expect(upcomingEvents(events, { showSoloEvents: true }, now).map((e) => e.title)).toEqual(['Standup', 'Focus time', 'Call'])
  expect(upcomingEvents(events, { showSoloEvents: false }, now).map((e) => e.title)).toEqual(['Standup', 'Call'])
})

test('the menu bar shows the next meeting and the time until it starts', () => {
  const settings = { showSoloEvents: true }
  expect(menuBarText([event('Later', 90), event('Standup', 12)], settings, now)).toBe('Standup · in 12 min')
  expect(menuBarText([event('Review', 80)], settings, now)).toBe('Review · in 1 h 20 min')
  expect(menuBarText([event('Running', -5)], settings, now)).toBe('Running · now')
  expect(menuBarText([event('Tomorrow', 13 * 60)], settings, now)).toBeNull()
  expect(menuBarText([event('Holiday', 10, { allDay: true })], settings, now)).toBeNull()
  expect(menuBarText([event('A very long meeting title that goes on', 5)], settings, now)).toBe('A very long meeting tit… · in 5 min')
})
