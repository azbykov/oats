import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../common/defaults'
import type { AppData, Folder, Note } from '../../../common/types'
import { folderRequest, shouldClassify, SUMMARY_CHARS } from './classify'

vi.mock('./store', () => ({ useStore: {} }))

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
const folder = (id: string): Folder => ({ id, name: id.toUpperCase(), createdAt: '2026-01-01T00:00:00.000Z' })
const data = (notes: Note[], patch: Partial<AppData> = {}) =>
  ({ notes, folders: [folder('a'), folder('b')], settings: DEFAULT_SETTINGS, ...patch }) as AppData

describe('folderRequest', () => {
  it('sends the written notes, the domains and each folder with its latest titles', () => {
    const now = note('n', {
      title: 'Kickoff',
      notesMarkdown: 'my notes',
      panels: [{ id: 'p', templateId: 't', title: 'Summary', markdown: 'x'.repeat(SUMMARY_CHARS + 10), html: '', createdAt: '' }],
      attendees: [
        { name: 'Ann', email: 'Ann@Acme.com' },
        { name: 'Bob', email: 'bob@acme.com' },
        { name: 'No mail' }
      ]
    })
    const inA = Array.from({ length: 7 }, (_, i) =>
      note(`a${i}`, { title: `A ${i}`, folderIds: ['a'], createdAt: `2026-01-0${i + 1}T00:00:00.000Z` })
    )
    const gone = note('g', { folderIds: ['b'], deletedAt: '2026-01-02T00:00:00.000Z' })
    const req = folderRequest(now, data([now, ...inA, gone]))
    expect(req.title).toBe('Kickoff')
    expect(req.domains).toEqual(['acme.com'])
    expect(req.summary).toHaveLength(SUMMARY_CHARS)
    expect(req.folders).toEqual([
      { id: 'a', name: 'A', recent: ['A 6', 'A 5', 'A 4', 'A 3', 'A 2'] },
      { id: 'b', name: 'B', recent: [] }
    ])
    expect(JSON.stringify(req)).not.toContain('Ann')
  })

  it('falls back to the typed notes, then the transcript', () => {
    expect(folderRequest(note('n', { notesMarkdown: 'typed' }), data([])).summary).toBe('typed')
    const said = note('n', { transcript: [{ id: 't', speaker: 'me', text: 'hello there', start: 0, end: 1 }] })
    expect(folderRequest(said, data([])).summary).toContain('hello there')
  })
})

describe('shouldClassify', () => {
  it('asks about a note past notes could not place', () => {
    const now = note('n')
    expect(shouldClassify(now, data([now]), [], [])).toBe(true)
  })

  it('does not ask when it was asked, the note is filed, there are no folders or it is turned off', () => {
    const asked = note('n', {
      classification: { at: '', folderId: null, sensitive: false, reason: '', status: 'dismissed' }
    })
    expect(shouldClassify(asked, data([asked]), [], [])).toBe(false)
    const filed = note('n', { folderIds: ['a'] })
    expect(shouldClassify(filed, data([filed]), [], [])).toBe(false)
    const now = note('n')
    expect(shouldClassify(now, data([now], { folders: [] }), [], [])).toBe(false)
    const off = data([now], { settings: { ...DEFAULT_SETTINGS, suggestFolders: false } })
    expect(shouldClassify(now, off, [], [])).toBe(false)
  })

  it('does not ask when past notes already suggest a folder', () => {
    const past = note('p', { calendarEventId: 'dr:1', seriesId: 'dr', folderIds: ['a'] })
    const now = note('n', { calendarEventId: 'dr:2', seriesId: 'dr' })
    expect(shouldClassify(now, data([past, now]), [], [])).toBe(false)
  })
})
