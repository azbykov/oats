// The labels that stand in for names and contacts while a request is with the model: ⟦P1⟧ for
// a person, ⟦O1⟧ an organisation, ⟦G1⟧ a place, ⟦X1⟧ a word the user chose to hide, ⟦E1⟧ an e-mail address, ⟦T1⟧ a phone number, ⟦L1⟧ a link, ⟦H1⟧ a messenger handle.
// Brackets of this kind mean nothing in Markdown, where [P1] would break links around it.

export type LabelKind = 'P' | 'O' | 'G' | 'X' | 'E' | 'T' | 'L' | 'H'

/** Label → what it stands for. Lives as long as one request. */
export type LabelMap = ReadonlyMap<string, string>

export const label = (kind: LabelKind, n: number) => `⟦${kind}${n}⟧`

// Models sometimes add a space or write the letter in Cyrillic or lower case.
const ANY_LABEL = /⟦\s*([POGXETLHРОХЕТН])\s*(\d+)\s*⟧/giu
const LATIN: Record<string, string> = { Р: 'P', О: 'O', Х: 'X', Е: 'E', Т: 'T', Н: 'H' }

/** Told to the model whenever a request has labels in it; without this it rewords some of them. */
export const LABELS_NOTE = `

Private details in this conversation are replaced with labels in double brackets: ⟦P1⟧ is a person, ⟦O1⟧ an organisation, ⟦G1⟧ a place or address, ⟦X1⟧ any other private word, ⟦E1⟧, ⟦T1⟧, ⟦L1⟧ and ⟦H1⟧ contacts. The same label is always the same one.
- Write a label exactly as it is, brackets included, wherever you would write the name. Never translate, shorten, inflect or explain it, and never invent a label that isn't here.
- The name itself will be put back in its dictionary form, so prefer sentences where the label is the subject.
- Don't guess who or what is behind a label.`

/** Everything still held back by a restorer is shorter than this: "⟦ P 1234 ⟧". */
const LONGEST = 12

/** Puts the real values back. A label the model made up stays as it is: nobody's name goes in its place. */
export function restore(text: string, labels: LabelMap): string {
  return text.replace(ANY_LABEL, (found, kind: string, n: string) => {
    const k = kind.toUpperCase()
    return labels.get(`⟦${LATIN[k] ?? k}${Number(n)}⟧`) ?? found
  })
}

export interface Restorer {
  /** The next piece of the reply; returns what can be shown already. */
  push(delta: string): string
  /** What was held back, once the reply is over or was stopped. */
  end(): string
}

/** Restores a reply that comes in pieces: a label cut in two is held back until the rest of it arrives. */
export function restorer(labels: LabelMap): Restorer {
  let held = ''
  return {
    push(delta) {
      held += delta
      const open = held.lastIndexOf('⟦')
      const unfinished = open >= 0 && !held.includes('⟧', open) && held.length - open < LONGEST
      const ready = unfinished ? held.slice(0, open) : held
      held = unfinished ? held.slice(open) : ''
      return restore(ready, labels)
    },
    end() {
      const rest = restore(held, labels)
      held = ''
      return rest
    }
  }
}

/** Something that should have been hidden is still in the text, so the request was not sent. */
export class LeakError extends Error {
  constructor(readonly found: string) {
    super(`Nothing was sent: “${found}” could not be hidden from the model.`)
    this.name = 'LeakError'
  }
}
