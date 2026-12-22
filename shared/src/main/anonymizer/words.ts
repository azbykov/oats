import { nominative } from './discover'
import { isGivenName, isPatronymic, personOf, SURNAME } from './forms'
import { COMMON, isLargePlace, isRole, isThing } from './keep'
import { fold, startsUpper, wordsOf, type Person } from './names'
import { crudeForms, properPart } from './places'

// The user's own say in what is hidden: words to hide always, words that are no names, and the
// words worth asking about before a session goes out.

/** Endings of a phrase change together, but not in step; two words are as many as get every mix. */
function phrases(text: string): string[] {
  const words = text.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  const lists = words.map(crudeForms)
  if (words.length === 1) return lists[0]
  if (words.length === 2) return lists[0].flatMap((a) => lists[1].map((b) => `${a} ${b}`))
  return [text]
}

const isNameWord = (w: string) => isGivenName(w) || isPatronymic(w) || SURNAME.test(fold(w))

/** "Вика Дрынза" is a person, each word of it a name; "ООО Ромашка" and "Синяя птица" are hidden only whole. */
function isPerson(words: string[]) {
  if (!words.length || words.some((w) => w.length > 1 && w === w.toUpperCase())) return false
  return words.every(isNameWord) || (words.length === 2 && words.every(startsUpper) && words.some(isNameWord))
}

/**
 * A word to hide always. Typed in lower case it is hidden however it is written; typed with a
 * capital, an everyday word ("Мороз") is hidden only where it has one too.
 */
export function hiddenWord(text: string): Person {
  const words = text.match(/[\p{L}\p{M}]+/gu) ?? []
  const sure = isPerson(words)
  const person = sure || words.length === 1 ? personOf(text) : { name: text, forms: [], capital: [] }
  const ends = phrases(text)
  const kind = sure ? 'P' : 'X'
  if (!startsUpper(text)) return { name: text, kind, forms: [...new Set([...person.forms, ...person.capital!, ...ends])] }
  // Endings are swapped blindly, so in lower case the result may be another word; a phrase can hardly be.
  const trusted = words.length > 1 || (sure && !COMMON.has(fold(text)))
  const capital = new Set([...person.capital!, ...(trusted ? [] : ends.filter((f) => !person.forms.includes(f)))])
  // The word itself, unless it is plainly a name, counts with a capital only.
  if (words.length === 1 && !person.forms.includes(text)) capital.add(text)
  return { name: text, kind, forms: [...new Set([...person.forms, ...(trusted ? ends : [])])].filter((f) => !capital.has(f)), capital: [...capital] }
}

/** Every form of the words that are no names, as `hide` and `unsure` compare them. */
export function allowedForms(words: string[]): Set<string> {
  return new Set(words.flatMap((w) => [fold(w), ...phrases(w).map((f) => wordsOf(f).join(' '))]))
}

/** What to show for a word: itself, then its real forms. Endings swapped blindly are left out, and so are Latin spellings of a Cyrillic word. */
export function shownForms(text: string): string[] {
  const p = hiddenWord(text)
  const words = text.match(/[\p{L}\p{M}]+/gu) ?? []
  const real = p.kind === 'P' || words.length === 1 ? personOf(text) : null
  const neuter = /^(.{2,}[вн])о$/u.exec(text)
  const forms = neuter ? ['а', 'у', 'ом', 'е'].map((e) => neuter[1] + e) : real ? [...real.forms, ...real.capital!] : []
  const out = new Map([[fold(text), text]])
  for (const f of forms) if (!out.has(fold(f)) && /[а-яё]/i.test(f) === /[а-яё]/i.test(text)) out.set(fold(f), startsUpper(text) ? f : f.toLowerCase())
  return [...out.values()]
}

/** "Лабковского" → "Лабковский", as long as what is hidden for the guess covers the word as it was written. */
function firstForm(word: string, seen: Set<string>) {
  // The word itself being in the text says nothing about which form it is.
  const guess = nominative(word, new Set([...seen].filter((w) => w !== fold(word))))
  const p = hiddenWord(guess)
  return [guess, ...p.forms, ...p.capital!].some((f) => fold(f) === fold(word)) ? guess : word
}

const POLITE = new Set('вы вас вам вами ваш ваша ваше ваши вашего вашей вашему вашим ваших вашими вашу вашем'.split(' '))
const TOKEN = /[\p{L}\p{M}]+(?:[-'’][\p{L}\p{M}]+)*/gu

/**
 * Capitalised words in the middle of a sentence that are still in the text once names are hidden.
 * In Russian only a name of something is written so; whether it gives the client away is for the
 * user to say. `text` has labels in it already.
 */
export function unsureWords(text: string, allowed: ReadonlySet<string>): string[] {
  const tokens = [...text.normalize('NFC').matchAll(TOKEN)]
  const lower = new Set(tokens.map((m) => m[0]).filter((w) => !startsUpper(w)))
  const upper = new Set(tokens.map((m) => m[0]).filter(startsUpper).map(fold))
  const found = new Map<string, string>()
  let last: { end: number; phrase: string } | null = null
  const keep = (phrase: string) => {
    const words = wordsOf(phrase)
    if (words.every((w) => allowed.has(w)) || allowed.has(words.join(' ')) || isThing(phrase) || isLargePlace(phrase) || isRole(phrase)) return
    const key = words.map((w) => crudeForms(w)[1] ?? w).join(' ')
    if (!found.has(key)) found.set(key, firstForm(properPart(phrase), upper))
  }
  for (const m of tokens) {
    const word = m[0]
    const before = text.slice(0, m.index)
    // The start of a line, of a sentence, of someone's words or of a quotation needs a capital anyway.
    const inside = /[\p{L}\p{N},;)⟧»”"]\s*[-–—(]?\s*$/u.test(before.slice(-8)) && !/\n\s*$|\n\s*[-*•\d.)]+\s*$/.test(before.slice(-12))
    const candidate = startsUpper(word) && word.length > 2 && /\p{Ll}/u.test(word) && !POLITE.has(fold(word)) && !lower.has(word.toLowerCase())
    if (last && candidate && /^[ \u00a0]$/.test(text.slice(last.end, m.index))) {
      last = { end: m.index + word.length, phrase: `${last.phrase} ${word}` }
      continue
    }
    if (last) keep(last.phrase)
    last = candidate && inside ? { end: m.index + word.length, phrase: word } : null
  }
  if (last) keep(last.phrase)
  return [...found.values()]
}
