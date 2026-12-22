import type { Prompt } from '../../common/product'
import { discover } from './discover'
import { EMAIL, findContacts } from './contacts'
import { label, LeakError, restorer, type LabelKind, type Restorer } from './labels'
import { fold, formsOf, nameFinder, startsUpper, wordsOf, type Person } from './names'
import { findNumbers } from './places'
import type { Ner } from './slovnet'

export { isName, personOf } from './forms'
export { LeakError } from './labels'
export type { Person } from './names'
export { loadNer, type Ner } from './slovnet'

// Hides names, contacts, workplaces, schools and small places from the model and puts them back in its reply. This is
// pseudonymization, not anonymity: what a person tells about themselves still goes out.
//
// It works on the finished prompt rather than on its fields, so a name can't slip by in a field
// someone forgot: a title, a folder, a question in the chat. The labels are numbered anew for
// every request and kept nowhere, since the model remembers nothing between requests.

/** What a request turns into on its way to the model. */
export interface Guarded {
  prompt: Prompt
  /** For the reply to this request. */
  restorer: Restorer
}

/** Stands between the app and the model. */
export interface Guard {
  /** Throws when the request must not go out. */
  hide(prompt: Prompt): Guarded | Promise<Guarded>
  /** Words of a text that look like names and would still be sent, for the user to decide on. */
  unsure(text: string): Promise<string[]>
  /** Every form each of these words is hidden in. */
  forms(words: string[]): Promise<string[][]>
}

/** Invisible characters inside a word, and letters stored in two parts, would hide a name from the search. */
const INVISIBLE = /(?<=\p{L})[\u00ad\u200b-\u200d\u2060\ufeff]+(?=\p{L})/gu
/** Our brackets in the user's own text would come back as somebody's name. */
const clean = (text: string) => text.normalize('NFC').replace(INVISIBLE, '').replace(/⟦/g, '[').replace(/⟧/g, ']')

/** The request with labels in it, and what each of them stands for. */
export interface Hidden {
  prompt: Prompt
  labels: Map<string, string>
}

export function anonymize(prompt: Prompt, known: Person[], ner?: Ner): Guarded {
  const hidden = hide(prompt, known, ner)
  return { prompt: hidden.prompt, restorer: restorer(hidden.labels) }
}

/**
 * `known` are the people the app has names for: the therapist, the client, whoever is in the
 * calendar. With `ner` everyone else the texts mention is found and hidden too, except for words
 * the user said are no names (`allowed`). Those never win over `known`: a client called Роман is
 * hidden whatever was said about the word before.
 */
export function hide(prompt: Prompt, known: Person[], ner?: Ner, allowed: ReadonlySet<string> = new Set()): Hidden {
  const system = clean(prompt.system)
  const contents = prompt.messages.map((m) => clean(m.content))
  const people = ner ? [...known, ...discover([system, ...contents], ner, known).filter((p) => !wordsOf(p.name).every((w) => allowed.has(w)))] : known
  const findNames = nameFinder(people)
  const labels = new Map<string, string>()
  const given = new Map<unknown, string>()
  const count: Partial<Record<LabelKind, number>> = {}

  const labelFor = (kind: LabelKind, key: unknown, value: string) => {
    let l = given.get(key)
    if (!l) {
      count[kind] = (count[kind] ?? 0) + 1
      l = label(kind, count[kind]!)
      given.set(key, l)
      labels.set(l, value)
    }
    return l
  }

  const cover = (text: string) => {
    const contacts = findContacts(text)
    if (ner) for (const n of findNumbers(text)) if (!contacts.some((c) => n.start < c.end && n.end > c.start)) contacts.push(n)
    contacts.sort((a, b) => a.start - b.start)
    let out = ''
    let from = 0
    // Names are looked for between the contacts: an address goes under one label as a whole.
    const names = (until: number) => {
      const part = text.slice(from, until)
      let at = 0
      for (const m of findNames(part)) {
        out += part.slice(at, m.start) + labelFor(m.person.kind ?? 'P', m.person, m.person.name)
        at = m.end
      }
      out += part.slice(at)
    }
    for (const c of contacts) {
      names(c.start)
      out += labelFor(c.kind, `${c.kind}:${c.key}`, text.slice(c.start, c.end))
      from = c.end
    }
    names(text.length)
    return out
  }

  const hidden: Prompt = {
    system: cover(system),
    messages: prompt.messages.map((m, i) => ({ ...m, content: cover(contents[i]) }))
  }
  verify([hidden.system, ...hidden.messages.map((m) => m.content)], people, allowed)
  return { prompt: hidden, labels }
}

/**
 * The last look before sending. It searches in its own, cruder way, so a mistake in the search
 * above is caught here instead of being repeated: the text is cut down to its bare words, and
 * no known form may be among them. `allowed` is let through: asked about it, the user said so.
 */
export function verify(texts: string[], people: Person[], allowed: ReadonlySet<string> = new Set()) {
  /** Bare words → the form as written, for any case and for capitals only. */
  const forms = new Map<string, string>()
  const capitals = new Map<string, string>()
  let longest = 1
  for (const p of people) {
    for (const [form, capital] of formsOf(p)) {
      const words = wordsOf(form)
      if (!words.length) continue
      ;(capital ? capitals : forms).set(words.join(' '), form)
      longest = Math.max(longest, words.length)
    }
  }
  for (const text of texts) {
    const address = text.match(EMAIL)?.filter((a) => !allowed.has(fold(a)))
    if (address?.length) throw new LeakError(address[0])
    // Labels, punctuation and dashes between words end a name: "Анна, Мария" is two of them.
    const raw = text.normalize('NFC').replace(/⟦[A-Z]\d+⟧|\s[-‐‑–]+|[-‐‑–]+\s/g, ' | ').match(/[\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}\s\-‐‑–'’]/gu) ?? []
    const words = raw.map(fold)
    for (let i = 0; i < words.length; i++) {
      let run = ''
      for (let n = 0; n < longest && i + n < words.length; n++) {
        run = n ? `${run} ${words[i + n]}` : words[i]
        const form = forms.get(run) ?? (startsUpper(raw[i]) ? capitals.get(run) : undefined)
        if (form && !allowed.has(run)) throw new LeakError(form)
      }
    }
  }
}
