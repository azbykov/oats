import { allForms, callForm, commonNames, fullNames, isGivenName, isPatronymic, phraseForms, rolesOf, SURNAME, type NameWord } from './forms'
import { COMMON, isLargePlace, isRole, isThing as isKept } from './keep'
import { fold, startsUpper, wordsOf, type Person } from './names'
import { crudeForms, findProper, properPart } from './places'
import type { Ner } from './slovnet'

// Everyone and everything the client mentions that the app knows nothing about: a husband, a
// boss, a school, a village. The model finds most of them; a list of names finds those it
// misses, first of all the ones typed in lower case. What is found once is hidden everywhere
// in the request, in every form.

const WORD = /[\p{L}\p{M}]+(?:[-'’][\p{L}\p{M}]+)*/gu
const VERB = /(?:л[аои]|[аияеу]л|[еёиуюая]т|[аеия]ю|ть)$/
const CYRILLIC = /[а-яё]/i
const count = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1)

/** The words that `word` may be a case form of, itself first. */
function basesOf(word: string): string[] {
  const out = new Set([word])
  if (!CYRILLIC.test(word)) return [word]
  for (let cut = 0; cut <= 3 && word.length - cut >= 2; cut++) {
    const s = word.slice(0, word.length - cut)
    for (const end of ['', 'а', 'я', 'й', 'ь', 'ий', 'ия', 'ая', 'ый']) if (cut || end) out.add(s + end)
  }
  return [...out]
}

const formSets = new Map<string, Set<string>>()
function formSet(base: string): Set<string> {
  let set = formSets.get(base)
  if (!set) {
    const role = isPatronymic(base) ? 'middle' : isGivenName(base) ? 'first' : null
    set = new Set((role ? allForms(base, role) : [...allForms(base, 'last'), ...allForms(base, 'first')]).map(fold))
    if (role !== 'middle') for (const f of callForm(base)) set.add(fold(f))
    if (formSets.size > 20_000) formSets.clear()
    formSets.set(base, set)
  }
  return set
}

/** "Морозу" → "Мороз", when "Мороз" or other forms of it were there too; otherwise the likeliest guess. */
export function nominative(word: string, seen: Set<string>): string {
  const f = fold(word)
  let best = word
  let bestScore = -1
  for (const base of basesOf(word)) {
    if (base !== word && !formSet(base).has(f)) continue
    let score = 0
    for (const s of formSet(base)) if (seen.has(s)) score += 2
    if (seen.has(fold(base))) score += 3
    if (isGivenName(base) || (isPatronymic(base) && /(?:ич|на)$/.test(base))) score += 4
    // "Кузнецову" is no nominative, "Кузнецов" is.
    if (/(?:[оеё]в|[иы]н)$/.test(base) || /[сц]кий$/.test(base)) score += 1
    if (base === word && !/(?:[уюыи]|[оеы]м|[оеё]й|[оеё]го)$/.test(word)) score += 1.5
    if (score > bestScore) [best, bestScore] = [base, score]
  }
  return best
}

function entry(name: string, kind: Person['kind'], forms: Iterable<string>, sure: (form: string) => boolean): Person {
  const out: Person = { name, kind, forms: [], capital: [] }
  for (const f of new Set(forms)) (sure(f) ? out.forms : out.capital!).push(f)
  if (!sure(name)) out.capital!.push(name)
  return out
}

/** A name stays a name in lower case unless it is a word too, and unknown words are not trusted. */
const sureName = (form: string) => wordsOf(form).every((w) => !COMMON.has(w) && w.length > 2 && (commonNames.has(w) || (w.length > 4 && fullNames.has(w)) || SURNAME.test(w) || isPatronymic(w)))

export function discover(texts: string[], ner: Ner, known: Person[] = []): Person[] {
  const people: string[][] = []
  const places = new Map<string, { kind: 'O' | 'G'; shown: Map<string, number> }>()

  const place = (kind: 'O' | 'G', found: string) => {
    const name = properPart(found.replace(/^[«"“„'\s]+|[»"”“'\s.,]+$/g, ''))
    if (!/\p{Lu}/u.test(name) || isKept(name) || isLargePlace(name) || isRole(name)) return
    // One label for "Кинешма" and "Кинешме".
    const key = wordsOf(name).map((w) => crudeForms(w)[1] ?? w).join(' ')
    if (!key) return
    const p = places.get(key) ?? { kind, shown: new Map() }
    count(p.shown, name)
    places.set(key, p)
  }

  for (const text of texts) {
    for (const p of findProper(text)) place(p.kind, p.text)
    // The instructions of the app itself are in English, and the model knows only Russian.
    for (const line of text.split('\n')) {
      if (!CYRILLIC.test(line)) continue
      const spans = ner.spans(line)
      for (const s of spans) {
        const found = line.slice(s.start, s.end)
        if (s.type !== 'PER') {
          // "Маш" and "Лен" look like firms to the model.
          if (isGivenName(found) || fullNames.has(fold(found))) people.push([found])
          else place(s.type === 'ORG' ? 'O' : 'G', found)
          continue
        }
        const isThing = (w: string) => isKept(w) && !isGivenName(w) && !fullNames.has(fold(w))
        if (isThing(found)) continue
        const words = (found.match(WORD) ?? []).filter((w) => !isRole(w) && !isThing(w) && startsUpper(w))
        // "Пришла Анна" at the start of a sentence.
        if (words.length > 1 && VERB.test(words[0]) && !isGivenName(words[0]) && isGivenName(words[1])) words.shift()
        // "Читаю Ялома" minus the author leaves a verb, not a name.
        const cut = (found.match(WORD) ?? []).some((w) => isThing(w))
        if (words.length && (!cut || words.some(isGivenName))) people.push(words)
      }
      for (const m of line.matchAll(WORD)) {
        if (spans.some((s) => m.index < s.end && m.index + m[0].length > s.start)) continue
        const parts = m[0].split('-')
        const upper = startsUpper(m[0])
        if (parts.some((w) => commonNames.has(fold(w)) || ((upper || w.length > 4) && fullNames.has(fold(w)))) || ((upper || /вн\p{L}{1,2}$/u.test(m[0])) && isPatronymic(m[0]))) people.push([title(m[0])])
      }
    }
  }

  // Any capitalised word may turn out to be the first form of a name found in another case.
  const seen = new Set(texts.flatMap((t) => (t.match(WORD) ?? []).filter(startsUpper)).map(fold))
  const base = new Map<string, string>()
  const baseOf = (w: string) => {
    let b = base.get(w)
    if (!b) base.set(w, (b = nominative(w, seen)))
    return b
  }

  // Full names first, so that "Цой" goes under the label of "Вика Цой".
  const phrases = new Map<string, NameWord[]>()
  const owners = new Map<string, Set<string>>()
  const single = new Map<string, string>()
  for (const words of people) {
    const parts = rolesOf(words.map(baseOf))
    for (const p of parts) single.set(fold(p.word), p.word)
    if (parts.length < 2) continue
    const key = parts.map((p) => fold(p.word)).join(' ')
    phrases.set(key, parts)
    const formal = parts.some((p) => p.role === 'middle')
    for (const p of parts) {
      const w = fold(p.word)
      const own = owners.get(w) ?? new Set()
      // "Ирина" need not be "Ирина Викторовна"; it may be a sister of the same name.
      own.add(formal && p.role === 'first' ? '' : key)
      owners.set(w, own)
    }
  }

  // "Виктор Петрович" is "Виктор Петрович Сидоров", when there is only one such.
  const shorter = new Map<string, string>()
  for (const [key, parts] of phrases) {
    const longer = [...phrases].filter(([k, all]) => k !== key && all.length > parts.length && parts.every((p) => all.some((a) => fold(a.word) === fold(p.word))))
    if (longer.length === 1) shorter.set(key, longer[0][0])
  }
  for (const [key, to] of shorter)
    for (const own of owners.values()) if (own.delete(key)) own.add(to)

  const wordForms = (w: string) => {
    const role = rolesOf([w])[0].role
    return [...formSet(w), ...(role === 'last' ? crudeForms(w).filter((f) => !/[оеё]в$/.test(f) || SURNAME.test(fold(w))) : [])]
  }
  const out: Person[] = []
  const owned = new Set<string>()
  const taken = new Set(known.flatMap((p) => [p.name, ...p.forms, ...(p.capital ?? [])]).map(fold))
  for (const [key, parts] of phrases) {
    if (shorter.has(key)) continue
    const same = [key, ...[...shorter].filter(([, to]) => to === key).map(([k]) => k)]
    const forms = same.flatMap((k) => phraseForms(phrases.get(k)!))
    for (const { word } of parts) {
      const own = owners.get(fold(word))!
      if (own.size === 1 && own.has(key) && !taken.has(fold(word))) {
        forms.push(...wordForms(word))
        owned.add(fold(word))
      }
    }
    // As written too, in case the guess at the first form was wrong.
    for (const words of people) if (words.length > 1 && same.includes(words.map((w) => fold(baseOf(w))).join(' '))) forms.push(words.join(' '))
    out.push(entry(parts.map((p) => p.word).join(' '), 'P', forms, sureName))
  }
  for (const [key, w] of single) {
    if (owned.has(key)) continue
    const surfaces = [...base].filter(([, b]) => b === w).map(([s]) => s)
    out.push(entry(w, 'P', [...wordForms(w), ...surfaces], sureName))
  }
  for (const { kind, shown } of places.values()) {
    const [name] = [...shown].sort((a, b) => b[1] - a[1])[0]
    const words = name.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
    // Words of a long name change together; every mix of endings is tried for two.
    const lists = words.map((w) => crudeForms(w))
    const forms = words.length === 1 ? lists[0] : words.length === 2 ? lists[0].flatMap((a) => lists[1].map((b) => `${a} ${b}`)) : []
    out.push(entry(name, kind, [...shown.keys(), ...forms], () => false))
  }
  return out
}

const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
