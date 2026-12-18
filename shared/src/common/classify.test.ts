import { describe, expect, it } from 'vitest'
import { parseVerdict } from './classify'

describe('parseVerdict', () => {
  it('reads a plain answer', () => {
    const text = '{"folderId":"f1","meetingType":"sales_or_prospect","sensitive":false,"reason":"Same client as the other calls"}'
    expect(parseVerdict(text, ['f1', 'f2'])).toEqual({
      folderId: 'f1',
      meetingType: 'sales_or_prospect',
      sensitive: false,
      reason: 'Same client as the other calls'
    })
  })

  it('finds the object inside fences and words around it', () => {
    const text = 'Here you go:\n```json\n{"folderId": null, "newFolder": "  Acme   rollout ", "sensitive": true, "reason": "x"}\n```'
    expect(parseVerdict(text, ['f1'])).toEqual({ folderId: null, newFolder: 'Acme rollout', sensitive: true, reason: 'x' })
  })

  it('drops a folder it was not shown, a type it made up and a non-boolean sensitive', () => {
    const text = '{"folderId":"f9","meetingType":"party","sensitive":"yes","reason":42}'
    expect(parseVerdict(text, ['f1'])).toEqual({ folderId: null, sensitive: false, reason: '' })
  })

  it('keeps no new folder next to an existing one', () => {
    expect(parseVerdict('{"folderId":"f1","newFolder":"Other","sensitive":false,"reason":""}', ['f1'])).toMatchObject({
      folderId: 'f1'
    })
    expect(parseVerdict('{"folderId":"f1","newFolder":"Other"}', ['f1'])).not.toHaveProperty('newFolder')
  })

  it('cuts long names and reasons', () => {
    const v = parseVerdict(JSON.stringify({ folderId: null, newFolder: 'a'.repeat(100), reason: 'b'.repeat(300) }), [])!
    expect(v.newFolder).toHaveLength(60)
    expect(v.reason).toHaveLength(160)
  })

  it('gives null for no object or broken JSON', () => {
    expect(parseVerdict('No folder fits.', [])).toBeNull()
    expect(parseVerdict('{"folderId": ', [])).toBeNull()
    expect(parseVerdict('[1,2]', [])).toBeNull()
  })
})
