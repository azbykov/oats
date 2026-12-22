import type { Found } from './contacts'
import { fold } from './names'

// Addresses and institutions found by the word next to them: "улица Садовая, 5", "школа № 12",
// "садик «Ромашка»". The word itself stays, so the model still knows it was a school.

const STREET =
  '(?:ул\\.|улиц[аеуы]|улицей|просп\\.|пр-т|проспект(?:а|у|ом|е)?|пер\\.|переул(?:ок|ка|ку|ком|ке)|шоссе|бульвар(?:а|у|ом|е)?|набережн(?:ая|ой|ую)|площад(?:ь|и|ью)|проезд(?:а|у|ом|е)?|мкр\\.?|микрорайон(?:а|у|ом|е)?|метро|ст\\. м\\.|ЖК|пос\\.|пос[её]л(?:ок|ка|ку|ком|ке)|деревн(?:я|и|е|ю|ей)|сел(?:о|а|у|е|ом)|станиц(?:а|ы|е|у|ей)|хутор(?:а|у|ом|е)?|район(?:а|у|ом|е)?)'
const PLACE_WORD =
  '(?:школ[аеуы]|школой|гимнази[яию]|гимназией|лице[йяюе]|лицеем|сад(?:а|у|ом|ик|ика|ику|иком|ике|е)?|детсад(?:а|у|ом|е)?|интернат(?:а|у|ом|е)?|больниц[аеуы]|больницей|поликлиник[аеиу]|поликлиникой|клиник[аеиу]|клиникой|роддом(?:а|у|ом|е)?|диспансер(?:а|у|ом|е)?|ПНД|ОВД|СИЗО|колони[яию]|колонией|колледж(?:а|у|ем|е)?|училищ(?:е|а|у|ем)|общежити[еяюи]|общежитием|войсков(?:ая|ой|ую) част[ьи]|центр(?:а|у|ом|е)?|фонд(?:а|у|ом|е)?|компани[яию]|компанией|фирм[аеуы]|фирмой|кафе|ресторан(?:а|у|ом|е)?|магазин(?:а|у|ом|е)?|салон(?:а|у|ом|е)?|агентств[оаеу]|агентством|институт(?:а|у|ом|е)?|университет(?:а|у|ом|е)?|завод(?:а|у|ом|е)?|ООО|ОАО|ЗАО|АО|ИП)'

/** A number that counts something is not a number of a school or a house: "в школе 3 года", "дом 2 этажа". */
const COUNTED =
  '(?!\\d|[.,:]\\d|\\s*(?:-?\\s*)?(?:лет|год|раз|дн|ден|день|недел|месяц|мес|час|мин|секунд|человек|чел(?!\\p{L})|класс|этаж|комнат|руб|тыс|млн|процент|%|январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр))'
const NUMBER = `\\d{1,4}(?:[-/ ]?[а-гА-Г](?![а-яё]))?(?:[/к]\\d+)?${COUNTED}`

const EDGE = '(?<![\\p{L}\\p{N}])'
const NUMBERED = new RegExp(`${EDGE}(?:${PLACE_WORD}|отделени[еяюи]|част[ьи])\\s+((?:№|N|номер)?\\s*${NUMBER})`, 'gidu')
const ORDINAL = new RegExp(`${EDGE}(\\d{1,4}-?(?:й|я|ю|ой|ая|ую|е|ом|го|му|ей))\\s+(?:${PLACE_WORD}|отделени[еяюи])(?!\\p{L})`, 'gidu')
const HOUSE = new RegExp(`${EDGE}(?:д\\.|дом(?:а|у|ом|е)?|корп(?:\\.|ус(?:а|е)?)|кв\\.|квартир[аеуы]|подъезд(?:а|е)?)\\s*((?:№|номер)?\\s*${NUMBER})`, 'gidu')

/** "Садовой", "Большой Ордынки", "8 Марта", «Мира». Capitals matter here, unlike in the word before. */
const PROPER = '(?:\\d{1,2}(?:-?[а-я]{1,2})?\\s+)?\\p{Lu}[\\p{L}-]+(?:[ ]\\p{Lu}[\\p{L}-]+){0,2}'
const caseless = (s: string) => s.replace(/(^\(\?:|\|)(\p{Ll})/gu, (_, open, c) => `${open}[${c}${c.toUpperCase()}]`)
const NAMED = new RegExp(`${EDGE}${caseless(STREET)}\\s+[«"“„]?(${PROPER})[»"”“]?(?:,?\\s+(${NUMBER}))?`, 'gdu')
const QUOTED = new RegExp(`${EDGE}${PLACE_WORD}\\s+[«"“„]([^»"”“\\n]{2,60})[»"”“]`, 'gidu')
/** "Садовая улица", "Ленинского проспекта". */
const BEFORE = new RegExp(`${EDGE}(\\p{Lu}[\\p{L}-]*(?:ая|ой|ую|ий|ого|ому|ом|ым|им|ый|ое))\\s+(?:улиц|проспект|переул|шоссе|бульвар|набережн|площад|проезд|район)\\p{Ll}*`, 'gdu')

/** Numbers of schools, houses and flats, which mean nothing anywhere else in the text. */
export function findNumbers(text: string): Found[] {
  const found: Found[] = []
  const add = (kind: 'O' | 'G', pattern: RegExp, group = 1) => {
    for (const m of text.matchAll(pattern)) {
      const span = m.indices?.[group]
      if (!span || found.some((f) => span[0] < f.end && span[1] > f.start)) continue
      found.push({ kind, start: span[0], end: span[1], key: text.slice(...span).replace(/\D+/g, '') })
    }
  }
  add('O', NUMBERED)
  add('O', ORDINAL)
  add('G', HOUSE)
  add('G', NAMED, 2)
  return found
}

export interface Proper {
  kind: 'O' | 'G'
  text: string
}

/** Streets, villages and institutions called by name. */
export function findProper(text: string): Proper[] {
  const all = (kind: 'O' | 'G', pattern: RegExp) => [...text.matchAll(pattern)].map((m) => ({ kind, text: m[1] }))
  return [...all('G', NAMED), ...all('G', BEFORE), ...all('O', QUOTED)]
}

const GENERIC = new RegExp(`^(?:${PLACE_WORD}|${STREET}|город(?:а|у|ом|е)?|г\\.|област[ьи])\\s+(?=[«"“„]?\\p{Lu})`, 'iu')
const STREET_AFTER = new RegExp(`\\s+${STREET}$`, 'iu')
/** "Поликлиника Литфонда" → "Литфонда": what kind of place it was may be known. */
export const properPart = (name: string) => {
  const rest = name.replace(GENERIC, '').replace(STREET_AFTER, '')
  return /^[«"“„]?\p{Lu}/u.test(rest) ? rest : name
}

const NOUN_ENDINGS = ['ами', 'ями', 'ого', 'его', 'ому', 'ему', 'ыми', 'ими', 'ой', 'ей', 'ою', 'ею', 'ом', 'ем', 'ам', 'ям', 'ах', 'ях', 'ов', 'ев', 'ым', 'им', 'ых', 'их', 'ий', 'ый', 'ая', 'яя', 'ую', 'юю', 'ое', 'ее', 'ые', 'ие', 'ия', 'ию', 'ии', 'а', 'я', 'о', 'е', 'и', 'ы', 'у', 'ю', 'ь', 'й']
const ENDS = new RegExp(`^(\\p{L}{3,}?)(?:${NOUN_ENDINGS.join('|')})$`, 'u')

/** Every case of a word nobody has rules for, by swapping its ending. Most of these are no words at all, which does no harm. */
export function crudeForms(word: string): string[] {
  const w = fold(word)
  if (!/^[а-я]{4,}$/.test(w)) return [word]
  const stem = ENDS.exec(w)?.[1] ?? w
  return [word, stem, ...NOUN_ENDINGS.map((e) => stem + e)]
}
