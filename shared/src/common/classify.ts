import { MEETING_TYPES, type FolderVerdict, type MeetingType } from './types'

// Reading the model's answer about a meeting's folder. Anything it says that we didn't ask
// for, or can't use, is dropped rather than trusted: a folder id it made up is no folder.

const MAX_FOLDER_NAME = 60
const MAX_REASON = 160

const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '')

/** The first JSON object in the text: models wrap it in ``` fences or a sentence now and then. */
function firstObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const v = JSON.parse(text.slice(start, end + 1))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

/** The verdict in the model's reply, keeping only folders it was shown; null when there is none to read. */
export function parseVerdict(text: string, folderIds: string[]): FolderVerdict | null {
  const v = firstObject(text)
  if (!v) return null
  const folderId = typeof v.folderId === 'string' && folderIds.includes(v.folderId) ? v.folderId : null
  const newFolder = folderId ? '' : line(v.newFolder, MAX_FOLDER_NAME)
  const meetingType = MEETING_TYPES.includes(v.meetingType as MeetingType) ? (v.meetingType as MeetingType) : undefined
  return {
    folderId,
    ...(newFolder && { newFolder }),
    ...(meetingType && { meetingType }),
    sensitive: v.sensitive === true,
    reason: line(v.reason, MAX_REASON)
  }
}
