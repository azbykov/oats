// Splits Russian text into words the way Slovnet's training data was split: a port of razdel's
// tokenize (github.com/natasha/razdel, MIT). Another way of splitting would cost accuracy.

export interface Token {
  start: number
  end: number
  text: string
}

type Kind = 'RU' | 'LAT' | 'INT' | 'PUNCT' | 'OTHER'
interface Atom extends Token {
  kind: Kind
}

const ENDINGS = '.?!…'
const DASHES = '‑–—−-'
// "{" is missing among the marks, as in razdel: the model learned from text split that way.
const ATOM = /([а-яё]+)|([a-z]+)|(\p{Nd}+)|([\\/!#$%&*+,.:;<=>?@^_`|~№…‑–—−\-«“‘»”’"„'([}\])])|(\S)/giu
const KINDS: Kind[] = ['RU', 'LAT', 'INT', 'PUNCT', 'OTHER']
const SMILE = /^[=:;]-?[)(]{1,3}$/

/** Whether the mark in the middle of `a mark b` holds the two together: "кто-то", "1,5", "24/7". */
function joinsAround(mark: string, a: Atom | undefined, b: Atom | undefined): boolean | null {
  const words = a && b && a.kind !== 'PUNCT' && b.kind !== 'PUNCT'
  const numbers = a?.kind === 'INT' && b?.kind === 'INT'
  if (DASHES.includes(mark) || mark === '_') return words || null
  if ('.,/\\'.includes(mark)) return numbers || null
  return null
}

function joins(atoms: Atom[], i: number, buffer: string): boolean {
  const left = atoms[i - 1]
  const right = atoms[i]
  // The mark is either just before the split or just after it.
  if (left.text.length === 1 && joinsAround(left.text, atoms[i - 2], right)) return true
  if (right.text.length === 1 && joinsAround(right.text, left, atoms[i + 1])) return true
  if (left.kind === 'PUNCT' && right.kind === 'PUNCT') {
    if (SMILE.test(buffer + right.text)) return true
    if (ENDINGS.includes(left.text) && ENDINGS.includes(right.text)) return true
    if (['--', '**'].includes(left.text + right.text)) return true
  }
  const wordy = (a: Atom) => a.kind === 'OTHER' || a.kind === 'RU' || a.kind === 'LAT'
  if (left.kind === 'OTHER' && wordy(right)) return true
  if (right.kind === 'OTHER' && wordy(left)) return true
  return left.text.toLowerCase() === 'yahoo' && right.text === '!'
}

export function tokenize(text: string): Token[] {
  const atoms: Atom[] = [...text.matchAll(ATOM)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
    text: m[0],
    kind: KINDS[m.slice(1).findIndex((g) => g !== undefined)]
  }))
  const out: Token[] = []
  atoms.forEach((atom, i) => {
    const last = out.at(-1)
    if (last && last.end === atom.start && joins(atoms, i, last.text)) {
      last.end = atom.end
      last.text += atom.text
    } else out.push({ start: atom.start, end: atom.end, text: atom.text })
  })
  return out
}

const PUNCTS = '!#$%&()[]\\/*+,.:;<=>?@^_{|}~-‐−‒⁃–—―`"\'«»„“ʼʻ”№…'
const isUpper = (s: string) => /\p{Lu}/u.test(s) && !/\p{Ll}/u.test(s)
const isLower = (s: string) => /\p{Ll}/u.test(s) && !/\p{Lu}/u.test(s)
const isTitle = (s: string) => s.length > 1 && isUpper(s[0]) && isLower(s.slice(1))

function outline(word: string) {
  if (word.length === 1) return isUpper(word) ? 'X' : 'x'
  if (isUpper(word)) return 'XX'
  if (isLower(word)) return 'xx'
  if (isTitle(word)) return 'Xx'
  const dash = word.indexOf('-')
  return dash >= 0 && isTitle(word.slice(0, dash)) && isTitle(word.slice(dash + 1)) ? 'Xx-Xx' : 'OTHER'
}

/** How the word looks (script and capitals), which the model sees next to the word itself. */
export function shapeOf(word: string) {
  if (/^[а-яё]/i.test(word)) return `RU_${outline(word)}`
  if (/^[a-z]/i.test(word)) return `EN_${outline(word)}`
  if (/^[+-]?\p{Nd}/u.test(word)) return 'NUM'
  if (PUNCTS.includes(word[0])) return `PUNCT_${word.length > 1 ? 'OTHER' : word}`
  return 'OTHER'
}
