// Finds known names in a text. It is given every form a name takes (cases, short forms); making
// those forms is a separate job.

/** Someone whose name must not reach the model. */
export interface Person {
  /** Put back in place of the label, whichever form was hidden. */
  name: string
  /** Every way the name may be written: "Мария", "Марии", "Маше", "Мария Иванова". `name` itself is always looked for. */
  forms: string[]
  /** Forms that are everyday words too ("вера", "света"): a name only when written with a capital letter. */
  capital?: string[]
  /** What the label says: a person unless told otherwise. */
  kind?: 'P' | 'O' | 'G' | 'X'
}

/** All forms of a person, each with whether it must start with a capital letter to count. */
export const formsOf = (p: Person): [form: string, capital: boolean][] => {
  const capital = new Set((p.capital ?? []).map(fold))
  return [...new Set([p.name, ...p.forms])].map((f): [string, boolean] => [f, capital.has(fold(f))]).concat((p.capital ?? []).map((f) => [f, true]))
}

export const startsUpper = (word: string) => /^\p{Lu}/u.test(word)

export const fold = (s: string) => s.normalize('NFC').toLowerCase().replace(/ё/g, 'е')

const WORD = /[\p{L}\p{M}\p{N}]+/gu
export const wordsOf = (text: string): string[] => fold(text).match(WORD) ?? []

/** What may stand between the words of one name: "Анна-Мария", "О'Коннор", "Иванов И. П.", a line break. */
const GAP = /^(?:\.?\s*|[-‐‑–'’])$/u

const BESIDE = /^[ \u00a0-]$/

export interface NameMatch {
  start: number
  end: number
  person: Person
}

export type NameFinder = (text: string) => NameMatch[]

export function nameFinder(people: Person[]): NameFinder {
  // First word of a form → the forms it may begin, longest first.
  const index = new Map<string, { words: string[]; capital: boolean; person: Person }[]>()
  const seen = new Set<string>()
  for (const person of people) {
    for (const [form, capital] of formsOf(person)) {
      const words = wordsOf(form)
      const key = (capital ? '^' : '') + words.join(' ')
      // Someone listed earlier keeps a form two people share: it is hidden either way.
      if (!words.length || seen.has(key)) continue
      seen.add(key)
      const list = index.get(words[0])
      if (list) list.push({ words, capital, person })
      else index.set(words[0], [{ words, capital, person }])
    }
  }
  for (const list of index.values()) list.sort((a, b) => b.words.length - a.words.length)

  return (text) => {
    const tokens = [...text.matchAll(WORD)].map((m) => ({ word: fold(m[0]), upper: startsUpper(m[0]), start: m.index, end: m.index + m[0].length }))
    const found: NameMatch[] = []
    for (let i = 0; i < tokens.length; ) {
      const hit = index.get(tokens[i].word)?.find(({ words, capital }) =>
        (!capital || tokens[i].upper) && words.every((w, j) => {
          const t = tokens[i + j]
          return t?.word === w && (j === 0 || GAP.test(text.slice(tokens[i + j - 1].end, t.start)))
        })
      )
      if (hit) {
        const [start, end] = [tokens[i].start, tokens[i + hit.words.length - 1].end]
        const last = found.at(-1)
        // First and last name found one by one are still one person.
        if (last?.person === hit.person && BESIDE.test(text.slice(last.end, start))) last.end = end
        else found.push({ start, end, person: hit.person })
      }
      i += hit?.words.length ?? 1
    }
    return found
  }
}
