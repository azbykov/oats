import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../../shared/src/common/defaults'
import { prompts } from './prompts'

describe('folders prompt', () => {
  it('shows the meeting and every folder with its notes, and asks for JSON', () => {
    const { system, messages } = prompts.folders!(
      {
        title: 'Tech "screen"',
        date: 'Friday, 18 December 2026',
        domains: ['outlook.com'],
        summary: '- live coding went well',
        folders: [
          { id: 'f1', name: 'Hiring', recent: ['Interview: designer', 'Interview: backend'] },
          { id: 'f2', name: 'Acme <deal>', recent: [] }
        ]
      },
      DEFAULT_SETTINGS
    )
    expect(system).toContain('one_on_one')
    expect(system).toContain('"folderId"')
    const text = messages[0].content
    expect(text).toContain('title="Tech &quot;screen&quot;"')
    expect(text).toContain('domains="outlook.com"')
    expect(text).toContain('<folder id="f1" name="Hiring">\n- Interview: designer\n- Interview: backend\n</folder>')
    expect(text).toContain('name="Acme &lt;deal>">\n(no notes yet)')
  })
})
