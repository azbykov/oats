import { describe, expect, it } from 'vitest'
import type { CalendarEvent, Folder, Note } from '../../../common/types'
import { eventSeriesPart, ruleFolders, seriesOf, shouldOffer, withDeclined, withoutRule, withRule, withSkip } from './series'

const note = (id: string, patch: Partial<Note> = {}): Note => ({
  id,
  title: id,
  notesHtml: '',
  notesMarkdown: '',
  transcript: [],
  panels: [],
  folderIds: [],
  attendees: [],
  createdAt: '2026-01-01T09:00:00.000Z',
  updatedAt: '2026-01-01T09:00:00.000Z',
  ...patch
})
const event = (id: string, seriesId?: string): CalendarEvent => ({
  id,
  title: 'Design review',
  start: '2026-01-05T09:00:00.000Z',
  end: '2026-01-05T10:00:00.000Z',
  attendees: [],
  ...(seriesId && { seriesId })
})
const folder = (id: string, patch: Partial<Folder> = {}): Folder => ({ id, name: id, createdAt: '2026-01-01T00:00:00.000Z', ...patch })
const AT = '2026-01-02T00:00:00.000Z'

describe('eventSeriesPart', () => {
  it('takes the UID off an occurrence id, even a UID with colons', () => {
    expect(eventSeriesPart('abc@google.com:1767600000000')).toBe('abc@google.com')
    expect(eventSeriesPart('urn:uuid:1234:1767600000000')).toBe('urn:uuid:1234')
  })
})

describe('seriesOf', () => {
  it('uses the series the note was made with', () => {
    expect(seriesOf(note('a', { seriesId: 's' }), [], [])).toBe('s')
  })

  it('finds the series of an older note through the calendar or through another note of it', () => {
    const old = note('a', { calendarEventId: 's:1' })
    expect(seriesOf(old, [old], [event('s:2', 's')])).toBe('s')
    expect(seriesOf(old, [old, note('b', { calendarEventId: 's:2' })], [])).toBe('s')
  })

  it('leaves a one-off meeting and a note without a meeting out', () => {
    const once = note('a', { calendarEventId: 'once:1' })
    expect(seriesOf(once, [once, note('b', { calendarEventId: 'other:1' })], [event('once:1')])).toBeUndefined()
    expect(seriesOf(note('c'), [], [])).toBeUndefined()
  })

  it('does not count a deleted note as another meeting of the series', () => {
    const old = note('a', { calendarEventId: 's:1' })
    expect(seriesOf(old, [old, note('b', { calendarEventId: 's:2', deletedAt: AT })], [])).toBeUndefined()
  })
})

describe('rules', () => {
  const ruled = withRule(folder('f'), 's', 'Design review', AT)

  it('puts a new meeting of the series into every folder with a rule for it', () => {
    const folders = [ruled, folder('g'), withRule(folder('h'), 's', 'Design review', AT), withRule(folder('i'), 'x', 'X', AT)]
    expect(ruleFolders(folders, event('s:3', 's'))).toEqual(['f', 'h'])
    expect(ruleFolders(folders, event('s:3'))).toEqual([])
  })

  it('leaves out a meeting the user took out of the folder, and takes it again once put back', () => {
    const skipped = withSkip(ruled, 's', 's:3', true)
    expect(ruleFolders([skipped], event('s:3', 's'))).toEqual([])
    expect(ruleFolders([skipped], event('s:4', 's'))).toEqual(['f'])
    expect(ruleFolders([withSkip(skipped, 's', 's:3', false)], event('s:3', 's'))).toEqual(['f'])
  })

  it('skips nothing in a folder without a rule for the series', () => {
    const plain = folder('g')
    expect(withSkip(plain, 's', 's:3', true)).toBe(plain)
  })

  it('makes one rule per series and stops asking once there is one or the user said no', () => {
    expect(withRule(ruled, 's', 'Again', AT)).toBe(ruled)
    expect(shouldOffer(folder('f'), 's')).toBe(true)
    expect(shouldOffer(ruled, 's')).toBe(false)
    expect(shouldOffer(withDeclined(folder('f'), 's'), 's')).toBe(false)
    expect(shouldOffer(withDeclined(folder('f'), 's'), 'other')).toBe(true)
  })

  it('forgets the no when a rule is made after all, and asks again once the rule is removed', () => {
    const made = withRule(withDeclined(folder('f'), 's'), 's', 'Design review', AT)
    expect(made.declinedSeries).toEqual([])
    expect(shouldOffer(withoutRule(made, 's'), 's')).toBe(true)
  })
})
