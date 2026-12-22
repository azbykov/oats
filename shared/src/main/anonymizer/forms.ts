import { getFirstnameGender, getLastnameGender, inclineFirstname, inclineLastname, inclineMiddlename } from 'lvovich'
import given from './given-names.json'
import { COMMON, isRole } from './keep'
import { fold, type Person } from './names'

// Every way a name may turn up in a session: its six cases, short and pet forms, first and
// last name in either order, Latin letters. A form that never occurs costs nothing; a missed
// one is a name sent out.

export type Role = 'first' | 'middle' | 'last'
type Gender = 'male' | 'female'
const CASES = ['nominative', 'genitive', 'dative', 'accusative', 'instrumental', 'prepositional'] as const
const GENDERS: Gender[] = ['male', 'female']

const rows = given.names as unknown as [name: string, short: string[], abroad: string[], common: 0 | 1 | 2][]
/** Short forms the list lacks, and names that are one name spelled two ways. */
const MORE: Record<string, string[]> = {
  Мария: ['Маня', 'Муся', 'Марья', 'Маруся'], Анна: ['Нюра', 'Нюта', 'Ася'], Александр: ['Шурик', 'Сашок', 'Санёк'], Александра: ['Саша', 'Шура', 'Саня', 'Алекса'],
  Дмитрий: ['Дима', 'Димка', 'Митя', 'Димон', 'Митяй'], Сергей: ['Серёжа', 'Серёга', 'Серж'], Наталья: ['Наталия', 'Таша'], София: ['Софья'], Софья: ['София', 'Соня', 'Софа'], Николай: ['Коля', 'Колян'],
  Екатерина: ['Катерина', 'Катя'], Елизавета: ['Лиза', 'Лизавета'], Михаил: ['Миша', 'Мишаня'], Владимир: ['Вова', 'Володя', 'Вован'], Ксения: ['Ксюша', 'Ксюха', 'Оксана'], Татьяна: ['Таня', 'Таньча'],
  Павел: ['Паша', 'Павлик'], Пётр: ['Петя', 'Петро'], Артём: ['Тёма', 'Артемий'], Виктория: ['Вика'], Юлия: ['Юля'], Дарья: ['Даша', 'Дарина'], Иван: ['Ваня'], Андрей: ['Андрюша', 'Дрон'], Алексей: ['Лёша', 'Лёха', 'Алёша'],
  Елена: ['Лена', 'Ленка', 'Леночка', 'Алёна'], Ольга: ['Оля', 'Олька', 'Олечка'], Ирина: ['Ира', 'Ирка', 'Ирочка'], Светлана: ['Света', 'Светка'], Людмила: ['Люда', 'Люся', 'Мила'], Галина: ['Галя', 'Галка'], Марина: ['Мариша', 'Маришка'],
  Надежда: ['Надя', 'Надюша'], Любовь: ['Люба', 'Любаша'], Вера: ['Верочка', 'Верка'], Анастасия: ['Настя', 'Настенька'], Виктор: ['Витя', 'Витёк'], Василий: ['Вася', 'Васёк'], Юрий: ['Юра', 'Юрка'], Константин: ['Костя', 'Костян'], Анатолий: ['Толя', 'Толик'], Валентина: ['Валя'], Борис: ['Боря'],
  Игорь: ['Игорёк', 'Гарик'], Максим: ['Макс'], Вероника: ['Ника'], Валерия: ['Лера', 'Лерка'], Маргарита: ['Рита', 'Ритка'], Лариса: ['Лара'], Тамара: ['Тома'], Георгий: ['Гоша', 'Жора'], Григорий: ['Гриша'], Геннадий: ['Гена'], Фёдор: ['Федя'], Антон: ['Антоха', 'Тоша'], Роман: ['Рома', 'Ромка'], Яков: ['Яша'],
  Эдуард: ['Эдик'], Леонид: ['Лёня', 'Лёнька'], Тимофей: ['Тима'], Тимур: ['Тимурка'], Алина: ['Алинка'], Кристина: ['Кристинка'], Лидия: ['Лида'], Антонина: ['Тоня'], Зинаида: ['Зина'], Раиса: ['Рая'], Инна: ['Инка'], Жанна: ['Жанка'], Руслан: ['Русик'], Семён: ['Сёма', 'Сеня'],
  Евгений: ['Женя', 'Жека'], Евгения: ['Женя'], Илья: ['Илюша', 'Илюха'], Полина: ['Поля'], Денис: ['Дэн', 'Диня'], Станислав: ['Стас'], Ростислав: ['Слава'], Вячеслав: ['Слава'], Владислав: ['Влад'], Даниил: ['Даня', 'Данила'], Лев: ['Лёва']
}

const shortOf = new Map<string, string[]>()
const fullOf = new Map<string, string[]>()
const abroadOf = new Map<string, string[]>()
const push = (map: Map<string, string[]>, key: string, value: string) => {
  const list = map.get(fold(key))
  if (!list) map.set(fold(key), [value])
  else if (!list.includes(value)) list.push(value)
}
for (const [name, short, abroad] of rows) {
  if (!shortOf.has(fold(name))) shortOf.set(fold(name), [])
  for (const s of [...short, ...(MORE[name] ?? [])]) {
    push(shortOf, name, s)
    push(fullOf, s, name)
  }
  for (const a of abroad) push(abroadOf, a, name)
}
for (const [name, short] of Object.entries(MORE))
  for (const s of short) {
    push(shortOf, name, s)
    push(fullOf, s, name)
  }

/** "Анна", "Аня", "Анна-Мария". */
export const isGivenName = (word: string) => fold(word).split('-').some((w) => shortOf.has(w) || fullOf.has(w))
/** "Викторовна", "Рашидовной", but not "духовной": before the ending there must be a man's name. */
export const isPatronymic = (word: string) => {
  const m = /^(.{2,}?)(?:[оеё]вич|[оеё]вн|ьич|ичн|инишн)(?:[аеуыи]|ой|ою|ем|ом)?$/.exec(fold(word))
  return !!m && !isGivenName(word) && (/вич|ич$|ича$|ичу$|ичем$/.test(fold(word)) || ['', 'й', 'ий', 'ь', 'а', 'я', 'и', 'о', 'л'].some((e) => isGivenName(m[1] + e)))
}

/** Names lvovich declines wrongly, by what the stem turns into. */
const FIXED: Record<string, string> = { соловей: 'соловь', воробей: 'воробь', муравей: 'муравь' }

const declined = new Map<string, string[]>()
/** The six cases of one word, in order; `gender` decides between "Иванова" (his) and "Ивановой" (hers). */
export function decline(word: string, role: Role, gender: Gender): string[] {
  const key = `${role}/${gender}/${word}`
  let forms = declined.get(key)
  if (!forms) {
    const how = { first: inclineFirstname, middle: inclineMiddlename, last: inclineLastname }[role]
    const soft = FIXED[fold(word)]
    forms = soft && gender === 'male'
      ? [word, ...['я', 'ю', 'я', 'ём', 'е'].map((e) => word[0] + soft.slice(1) + e)]
      : CASES.map((c) => how(word, c, gender) || word)
    if (declined.size > 20_000) declined.clear()
    declined.set(key, forms)
  }
  return forms
}

/** Both genders, and the endings lvovich writes one way and people another: "Ткачом", "Серёжей". */
export function allForms(word: string, role: Role): string[] {
  const out = new Set<string>()
  for (const g of GENDERS)
    for (const f of decline(word, role, g)) {
      out.add(f)
      if (/[жшчщц](?:ем|ом|ой|ей)$/.test(f)) out.add(f.replace(/[ео](?=[мй]$)/, (v) => (v === 'е' ? 'о' : 'е')))
      // "Марией" is "Марьей" in speech, and "Любови" is "Любы" only for the short form.
      if (role === 'first' && /ь[еёо]й$|ией$/.test(f)) out.add(f.replace(/ией$/, 'ьей'))
    }
  return [...out]
}

/** "Лена" → "Ленка", "Леночка"…; "Аня" → "Анька", "Анечка"… */
function petForms(short: string): string[] {
  const s = short.slice(0, -1)
  if (/[^аеёиоуыэюя][аa]$/.test(short)) return ['ка', 'очка', 'ечка', 'енька', 'уля', 'уня', 'уха'].map((e) => s + e)
  if (/[^аеёиоуыэюя]я$/.test(short)) return ['ька', 'ечка', 'енька', 'юля', 'юша', 'юха'].map((e) => s + e)
  if (/[бвгдзклмнпрст]$/.test(short)) return ['ик', 'чик', 'ка', 'ушка', 'очка'].map((e) => short + e)
  return []
}

/** What people are called to their face: "Маш", "Наташ", "Кость". */
export const callForm = (short: string) => (/.{2,}[^аеёиоуыэюяьй][ая]$/.test(short) ? [short.slice(0, -1) + (short.endsWith('я') ? 'ь' : '')] : [])

// ── Latin letters ───────────────────────────────────────────────────────────

const LATIN: [string, string][][] = [
  [['ий', 'y'], ['щ', 'shch'], ['ж', 'zh'], ['х', 'kh'], ['ц', 'ts'], ['ч', 'ch'], ['ш', 'sh'], ['ю', 'yu'], ['я', 'ya'], ['й', 'y'], ['ё', 'e']],
  [['ий', 'iy'], ['щ', 'sch'], ['ж', 'zh'], ['х', 'h'], ['ц', 'ts'], ['ч', 'ch'], ['ш', 'sh'], ['ю', 'iu'], ['я', 'ia'], ['й', 'i'], ['ё', 'yo']]
]
const PLAIN: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', з: 'z', и: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', ъ: '', ы: 'y', ь: '', э: 'e' }
const toLatin = (word: string) =>
  LATIN.map((pairs) => {
    let s = word.toLowerCase()
    for (const [from, to] of pairs) s = s.replaceAll(from, to)
    return s.replace(/[а-я]/g, (c) => PLAIN[c] ?? c)
  })

const CYRILLIC: [RegExp, string][] = (
  [['shch|sch', 'щ'], ['zh', 'ж'], ['kh', 'х'], ['ts|tz', 'ц'], ['tch|ch', 'ч'], ['sh', 'ш'], ['yo', 'ё'], ['yu|iu|ju', 'ю'], ['ya|ia|ja', 'я'], ['ye', 'е'], ['(?<=[a-z])s?ky$', 'ский'], ['(?<=sk)i$', 'ий'], ['iy$|ii$', 'ий'], ['(?<=[аеоуиaeoui])y', 'й'], ['(?<=[a-zа-я])y$', 'ий'], ['x', 'кс'], ['ck', 'к']] as const
).map(([from, to]) => [new RegExp(from, 'g'), to])
const LETTERS: Record<string, string> = { a: 'а', b: 'б', c: 'к', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'х', i: 'и', j: 'й', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', q: 'к', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', w: 'в', y: 'ы', z: 'з' }
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase()

/** "Maria" → "Мария", "Ostrovsky" → "Островский": what a name in a calendar sounds like in the session. */
function toCyrillic(word: string): string[] {
  let s = word.toLowerCase().normalize('NFD').replace(/\p{M}|['’]/gu, '')
  const known = abroadOf.get(s) ?? []
  for (const [from, to] of CYRILLIC) s = s.replace(from, to)
  s = title(s.replace(/[a-z]/g, (c) => LETTERS[c] ?? c))
  // Latin spelling drops the soft sign: "Vasiliev", "Tatiana".
  const soft = s.replace(/([лнтс])и(?=[ея])|([лнтс])(?=[ея]в)/, '$1$2ь')
  return [...new Set([...known, s, soft])]
}

// ── A person ────────────────────────────────────────────────────────────────

export interface NameWord {
  word: string
  role: Role
}

export function rolesOf(words: string[]): NameWord[] {
  return words.map((word) => ({ word, role: isPatronymic(word) ? 'middle' : isGivenName(word) ? 'first' : 'last' }))
}

export function genderOf(words: NameWord[]): Gender | null {
  for (const { word, role } of words) {
    const g = role === 'middle' ? (/[аы]$|ой$|е$/.test(word) && /н.{1,2}$/.test(word) ? 'female' : 'male') : role === 'first' ? getFirstnameGender(word) : getLastnameGender(word)
    if (g === 'male' || g === 'female') return g
  }
  return null
}

/** The words of a name declined together: "Анной Ли", "Ирины Викторовны". */
export function phraseForms(words: NameWord[]): string[] {
  const g = genderOf(words)
  return (g ? [g] : GENDERS).flatMap((gender) => CASES.map((_, i) => words.map((w) => decline(w.word, w.role, gender)[i]).join(' ')))
}

/** "Speaker 2" and "Мама" in a list of people are nobody's names. */
export const isName = (name: string) => name.includes('@') || (name.match(/[\p{L}\p{M}]{2,}/gu) ?? []).some((w) => !isRole(w))

/** Surnames recognisable as such, so that one typed in lower case is still a surname. */
export const SURNAME = /.{2}(?:[оеё]в(?:а|у|ым|е|ой)?|[иы]н(?:а|у|ым|е|ой)?|[сц]к(?:ий|ого|ому|им|ом|ая|ой|ую)|енко|чук(?:а|у|ом|е)?|дзе|швили|ян(?:а|у|ом|е)?)$/

const CYR = /[а-яё]/i

/**
 * A person known to the app by `name`, as it is in the client's card, a calendar or a list of
 * speakers. An e-mail address in place of a name has no forms: it is hidden as an address.
 */
export function personOf(name: string): Person {
  const forms = new Set<string>()
  const capital = new Set<string>()
  const add = (form: string, sure = true) => (sure && !COMMON.has(fold(form)) ? forms : capital).add(form)

  const words = name.includes('@') ? [] : (name.match(/[\p{L}\p{M}'’-]{2,}/gu) ?? []).filter((w) => !isRole(w)).map((w) => (w === w.toLowerCase() || w === w.toUpperCase() ? title(w) : w))
  // Every reading of the name in Cyrillic; one reading when it is in Cyrillic already.
  const readings = words.reduce<string[][]>((all, w) => all.flatMap((r) => (CYR.test(w) ? [w] : toCyrillic(w)).map((c) => [...r, c])), [[]]).slice(0, 12)

  for (const reading of words.length ? readings : []) {
    const parts = rolesOf(reading)
    const first = parts.find((p) => p.role === 'first')
    const middle = parts.find((p) => p.role === 'middle')
    const last = parts.find((p) => p.role === 'last')

    const calls = new Set<string>()
    if (first) {
      calls.add(first.word)
      // "Маша" in the card is "Мария" on paper, and the other way round.
      const full = [first.word, ...(fullOf.get(fold(first.word)) ?? [])]
      for (const f of full) {
        calls.add(f)
        for (const s of shortOf.get(fold(f)) ?? []) calls.add(s)
      }
      for (const s of [...calls]) if (s.length <= 7) petForms(s).forEach((p) => calls.add(p))
    }
    // "Маше Ивановой" is made of two of these: the search joins neighbours that are one person.
    for (const c of calls) {
      for (const f of allForms(c, 'first')) add(f)
      for (const f of callForm(c)) add(f, false)
    }
    // A last name can be any word at all ("Мороз", "Гусь"), so in lower case only the obvious ones count.
    for (const p of parts) if (p.role === 'last') for (const f of allForms(p.word, 'last')) add(f, SURNAME.test(fold(p.word)))
    if (middle) for (const f of allForms(middle.word, 'middle')) add(f)
    if (first && middle) phraseForms([first, middle]).forEach((f) => add(f))
    if (parts.length > 1) phraseForms(parts).forEach((f) => add(f))

    for (const p of [...(first ? [first.word, ...(shortOf.get(fold(first.word)) ?? [])] : []), ...(last ? [last.word] : [])])
      for (const l of toLatin(p)) add(title(l), false)
  }
  return { name, forms: [...forms], capital: [...capital] }
}

// ── A second look after the model's ─────────────────────────────────────────

const allFormsOf = (names: string[]) => new Set(names.flatMap((n) => allForms(n, 'first')).map(fold).filter((f) => f.length > 2 && !COMMON.has(f)))
/** The names most people have, with the short forms picked by hand: a name even in lower case. */
export const commonNames: ReadonlySet<string> = allFormsOf([...rows.filter((r) => r[3] === 2).map((r) => r[0]), ...Object.entries(MORE).flat(2)])
/** Less common ones: the short of them are a name only when capitalised. */
export const fullNames: ReadonlySet<string> = allFormsOf(rows.filter((r) => r[3] > 0).map((r) => r[0]))
