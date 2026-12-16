import { SquarePen } from 'lucide-react'
import { shortcut } from '../lib/platform'
import { useStore } from '../lib/store'
import { Button } from './ui'

/** The main action at the top right of a page: a dark pill, as in Granola. In a folder the note goes there. */
export function NewNoteButton({ folderId }: { folderId?: string }) {
  const { navigate, createNote } = useStore.getState()
  const create = () => createNote(folderId ? { folderIds: [folderId] } : undefined)
  return (
    <Button
      variant="primary"
      className="h-8! rounded-full! px-3.5! text-base"
      title={`New note (${shortcut('N')})`}
      onClick={() => navigate({ view: 'note', id: create().id })}
    >
      <SquarePen size={15} /> New note
    </Button>
  )
}
