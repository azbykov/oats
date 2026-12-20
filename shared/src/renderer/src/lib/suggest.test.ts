import { describe, expect, it } from 'vitest'
import type { Attendee, Folder, Note } from '../../../common/types'
import { withRule } from './series'
import { seriesFolderName, suggestFolder, type SuggestContext } from './suggest'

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
const folder = (id: string): Folder => ({ id, name: id, createdAt: '2026-01-01T00:00:00.000Z' })
const person = (email: string): Attendee => ({ name: email, email })
const ctx = (notes: Note[], patch: Partial<SuggestContext> = {}): SuggestContext => ({
  notes,
  folders: [folder('design'), folder('hiring'), folder('sales')],
  events: [],
  ownEmails: [],
  declinedSeries: [],
  ...patch
})

describe('suggestFolder: past notes', () => {
  it('suggests the folder that holds another meeting of the series', () => {
    const past = note('p', { calendarEventId: 'dr:1', seriesId: 'dr', folderIds: ['design'] })
    const now = note('n', { calendarEventId: 'dr:2', seriesId: 'dr' })
    expect(suggestFolder(now, ctx([past, now]))).toEqual({ type: 'folder', folderId: 'design', reason: 'series' })
  })

  it('finds the series of older notes by their event id', () => {
    const past = note('p', { calendarEventId: 'dr:1', folderIds: ['design'] })
    const now = note('n', { calendarEventId: 'dr:2' })
    expect(suggestFolder(now, ctx([past, now]))).toMatchObject({ folderId: 'design', reason: 'series' })
  })

  it('matches calendar meetings by title, but not ad-hoc notes', () => {
    const past = note('p', { title: 'Pricing sync', calendarEventId: 'a:1', folderIds: ['sales'] })
    const now = note('n', { title: '  pricing   SYNC ', calendarEventId: 'b:1' })
    expect(suggestFolder(now, ctx([past, now]))).toMatchObject({ folderId: 'sales', reason: 'title' })

    const call = note('c', { title: 'Zoom call', folderIds: ['sales'] })
    const another = note('d', { title: 'Zoom call' })
    expect(suggestFolder(another, ctx([call, another]))).toBeNull()
  })

  it('does not match on a title that says nothing', () => {
    const past = note('p', { title: 'Untitled event', calendarEventId: 'a:1', folderIds: ['sales'] })
    const now = note('n', { title: 'Untitled event', calendarEventId: 'b:1' })
    expect(suggestFolder(now, ctx([past, now]))).toBeNull()
  })

  it('follows a person whose meetings mostly sit in one folder', () => {
    const notes = [
      note('a', { attendees: [person('ruby@labs.io')], folderIds: ['hiring'] }),
      note('b', { attendees: [person('ruby@labs.io')], folderIds: ['hiring'] }),
      note('c', { attendees: [person('ruby@labs.io')] })
    ]
    const now = note('n', { attendees: [person('Ruby@Labs.io')] })
    expect(suggestFolder(now, ctx([...notes, now]))).toMatchObject({ folderId: 'hiring', reason: 'people' })
  })

  it('ignores a person spread over several folders, the user, and someone at every meeting', () => {
    const spread = [
      note('a', { attendees: [person('boss@co.com')], folderIds: ['hiring'] }),
      note('b', { attendees: [person('boss@co.com')], folderIds: ['sales'] }),
      note('c', { attendees: [person('boss@co.com')], folderIds: ['design'] })
    ]
    const now = note('n', { attendees: [person('boss@co.com')] })
    expect(suggestFolder(now, ctx([...spread, now]))).toBeNull()

    const mine = [note('a', { attendees: [person('me@co.com')], folderIds: ['hiring'] })]
    const mineNow = note('n', { attendees: [person('me@co.com')] })
    expect(suggestFolder(mineNow, ctx([...mine, mineNow], { ownEmails: ['ME@co.com'] }))).toBeNull()

    const everywhere = [
      ...['a', 'b', 'c', 'd'].map((id) => note(id, { attendees: [person('me@co.com')], folderIds: ['hiring'] })),
      note('e', { attendees: [person('me@co.com')] })
    ]
    expect(suggestFolder(mineNow, ctx([...everywhere, mineNow]))).toBeNull()
  })

  it('adds the scores up and takes the highest', () => {
    const notes = [
      note('a', { title: 'Weekly sync', calendarEventId: 'x:1', folderIds: ['sales'] }),
      note('b', { title: 'Weekly sync', calendarEventId: 'y:1', attendees: [person('ann@client.com')], folderIds: ['design'] })
    ]
    const now = note('n', { title: 'Weekly sync', calendarEventId: 'z:1', attendees: [person('ann@client.com')] })
    expect(suggestFolder(now, ctx([...notes, now]))).toMatchObject({ folderId: 'design', reason: 'title' })
  })

  it('suggests nothing on a tie, for a note already in a folder, or for a folder turned down for this note', () => {
    const tie = [
      note('a', { title: 'Sync', calendarEventId: 'x:1', folderIds: ['sales'] }),
      note('b', { title: 'Sync', calendarEventId: 'y:1', folderIds: ['design'] })
    ]
    const now = note('n', { title: 'Sync', calendarEventId: 'z:1' })
    expect(suggestFolder(now, ctx([...tie, now]))).toBeNull()

    const past = note('p', { calendarEventId: 'dr:1', seriesId: 'dr', folderIds: ['design'] })
    const filed = note('n', { calendarEventId: 'dr:2', seriesId: 'dr', folderIds: ['hiring'] })
    expect(suggestFolder(filed, ctx([past, filed]))).toBeNull()
    const declined = note('n', { calendarEventId: 'dr:2', seriesId: 'dr', dismissedFolderSuggestions: ['design'] })
    expect(suggestFolder(declined, ctx([past, declined]))).toBeNull()
  })

  it('leaves deleted notes out', () => {
    const past = note('p', { calendarEventId: 'dr:1', seriesId: 'dr', folderIds: ['design'], deletedAt: '2026-01-02T00:00:00.000Z' })
    const now = note('n', { calendarEventId: 'dr:2', seriesId: 'dr' })
    expect(suggestFolder(now, ctx([past, now]))).toBeNull()
  })
})

describe('suggestFolder: a folder for a series', () => {
  const series = (n: number) =>
    Array.from({ length: n }, (_, i) => note(`s${i}`, { title: 'Weekly design review', calendarEventId: `dr:${i}`, seriesId: 'dr' }))

  it('offers a folder once a series has three notes and none of them is filed', () => {
    const [now, ...rest] = series(3)
    expect(suggestFolder(now, ctx([now, ...rest]))).toEqual({ type: 'new-folder', seriesId: 'dr', name: 'Design review', count: 3 })
    const [two, ...one] = series(2)
    expect(suggestFolder(two, ctx([two, ...one]))).toBeNull()
  })

  it('does not offer it for a series the user said no to, or one a folder already takes', () => {
    const [now, ...rest] = series(3)
    expect(suggestFolder(now, ctx([now, ...rest], { declinedSeries: ['dr'] }))).toBeNull()
    const folders = [withRule(folder('design'), 'dr', 'Design review', '2026-01-01T00:00:00.000Z')]
    expect(suggestFolder(now, ctx([now, ...rest], { folders }))).toBeNull()
  })
})

describe('seriesFolderName', () => {
  it('drops the repeat word in front', () => {
    expect(seriesFolderName('Weekly design review')).toBe('Design review')
    expect(seriesFolderName('Еженедельная планёрка')).toBe('Планёрка')
    expect(seriesFolderName('Weekly')).toBe('Weekly')
    expect(seriesFolderName('  ')).toBe('Meeting series')
  })
})
