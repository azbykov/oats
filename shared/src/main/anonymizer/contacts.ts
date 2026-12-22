import type { LabelKind } from './labels'

// Contacts found by their shape. A number hidden without need costs little, since the reply
// gets it back; a phone number let through can't be taken back. So the patterns are broad.

export interface Found {
  kind: LabelKind
  start: number
  end: number
  /** The same for every way of writing this contact, so it gets one label. */
  key: string
}

export const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu
// meeting://m1 is how answers cite notes, and stays.
const LINK = /(?:https?:\/\/|www\.|\b(?:t\.me|wa\.me|vk\.com|instagram\.com)\/)[^\s<>"'`)\]⟦⟧]+/giu
const HANDLE = /(?<![\p{L}\p{N}_.@/])@[A-Za-z][A-Za-z0-9_]{3,}/gu
const PHONE = /(?<![\p{L}\p{N}])\+?\(?\d(?:[ \u00a0\u2009\u202f().\-‐‑–]{0,3}\d){8,14}(?![\p{L}\p{N}])/gu

/** Blanked out before phone numbers are looked for, so that "2026-12-22 14:30" isn't one and a number after a date is. */
const DATE = /(?<!\d)(?:(?:19|20)\d\d-\d\d-\d\d|\d\d?\.\d\d?\.(?:19|20)\d\d)(?!\d)/g

function phoneKey(text: string) {
  const digits = text.replace(/\D/g, '')
  // 8 916… and +7 916… are one number.
  return digits.length === 11 && digits[0] === '8' ? `7${digits.slice(1)}` : digits
}

/** Contacts in the text, in order, none overlapping another. */
export function findContacts(text: string): Found[] {
  const found: Found[] = []
  const add = (kind: LabelKind, pattern: RegExp, keyOf: (s: string) => string, where = text) => {
    for (const m of where.matchAll(pattern)) {
      // A full stop or comma after a link ends the sentence, not the link.
      const value = kind === 'L' ? m[0].replace(/[.,;:!?]+$/, '') : m[0]
      const start = m.index
      const end = start + value.length
      if (found.some((f) => start < f.end && end > f.start)) continue
      found.push({ kind, start, end, key: keyOf(value) })
    }
  }
  const lower = (s: string) => s.toLowerCase()
  add('L', LINK, lower)
  add('E', EMAIL, lower)
  add('H', HANDLE, lower)
  add('T', PHONE, phoneKey, text.replace(DATE, (d) => 'x'.repeat(d.length)))
  return found.sort((a, b) => a.start - b.start)
}
