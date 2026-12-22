import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { anonymize, loadNer, personOf, type Ner, type Person } from './index'
import type { SpanType } from './slovnet'
import { shapeOf, tokenize } from './slovnet/tokenize'

const hideWith = (ner: Ner | undefined, content: string, known: Person[] = []) => {
  const { prompt, restorer } = anonymize({ system: '', messages: [{ role: 'user', content }] }, known, ner)
  return { text: prompt.messages[0].content, back: (s: string) => restorer.push(s) + restorer.end() }
}
/** Stands in for the model: finds exactly what it is told to. */
const finds = (...what: [string, SpanType][]): Ner => ({
  spans: (text) =>
    what
      .flatMap(([s, type]) => (text.includes(s) ? [{ start: text.indexOf(s), end: text.indexOf(s) + s.length, type }] : []))
      .sort((a, b) => a.start - b.start)
})
const nothing = finds()

describe('people the app knows', () => {
  const hide = (text: string, ...names: string[]) => hideWith(undefined, text, names.map(personOf)).text

  test('all cases, short forms and the way they are called', () => {
    expect(hide('Мария, Марии, Марией, Маше, Машей, Маш, Машенька, Марусю', 'Мария Иванова')).toBe(Array(8).fill('⟦P1⟧').join(', '))
    expect(hide('Мария Иванова, Марией Ивановой, Иванова Маша, Маше Ивановой, Ивановой', 'Мария Иванова')).toBe(Array(5).fill('⟦P1⟧').join(', '))
    expect(hide('к серёже, с Серёжей, Сергею Ткачу, с Ткачом, с Ткачем', 'Сергей Ткач')).toBe('к ⟦P1⟧, с ⟦P1⟧, ⟦P1⟧, с ⟦P1⟧, с ⟦P1⟧')
  })

  test('a short name in the card finds the full one', () => {
    expect(hide('Дмитрий, Диме, Дмитрием', 'Дима')).toBe('⟦P1⟧, ⟦P1⟧, ⟦P1⟧')
  })

  test('a name that is a word too counts only with a capital letter', () => {
    expect(hide('Вера пришла. Есть вера в себя, у Веры, без веры', 'Вера')).toBe('⟦P1⟧ пришла. Есть вера в себя, у ⟦P1⟧, без веры')
    expect(hide('Лев, у Льва, левый берег, к тому же', 'Лев', 'Тома')).toBe('⟦P1⟧, у ⟦P1⟧, левый берег, к тому же')
  })

  test('Latin and Cyrillic are one name', () => {
    expect(hide('Мария Островская и Maria, у Островской', 'Maria Ostrovskaya')).toBe('⟦P1⟧ и ⟦P1⟧, у ⟦P1⟧')
    expect(hide('Dmitry и Dmitriy', 'Дмитрий')).toBe('⟦P1⟧ и ⟦P1⟧')
  })
})

describe('people the app does not know', () => {
  test('found once, hidden everywhere in every form', () => {
    const { text, back } = hideWith(finds(['Нодару', 'PER']), 'Уехал к Нодару. С Нодаром проще. Нодар звонил.')
    expect(text).toBe('Уехал к ⟦P1⟧. С ⟦P1⟧ проще. ⟦P1⟧ звонил.')
    expect(back('⟦P1⟧')).toBe('Нодар')
  })

  test('a last name goes with its full name, a first name before a patronymic may be someone else', () => {
    expect(hideWith(finds(['Вика Цой', 'PER']), 'Вика Цой пришла. Цой молчит, Вике грустно.').text).toBe('⟦P1⟧ пришла. ⟦P1⟧ молчит, ⟦P1⟧ грустно.')
    const { text, back } = hideWith(finds(['Ирина Викторовна', 'PER']), 'Ирина Викторовна ругалась, а сестра Ирина нет.')
    expect(text).toBe('⟦P1⟧ ругалась, а сестра ⟦P2⟧ нет.')
    expect(back('⟦P1⟧, ⟦P2⟧')).toBe('Ирина Викторовна, Ирина')
  })

  test('common names are found without the model, in lower case too', () => {
    expect(hideWith(nothing, 'ссора с димой, настя молчала, валентина петровна').text).toBe('ссора с ⟦P1⟧, ⟦P2⟧ молчала, ⟦P3⟧ ⟦P4⟧')
  })

  test('plain words stay', () => {
    const text = 'К тому же я иду, или нет. Ага. Семена посадила. Любовная связь, духовный рост. Надежда есть, вера кончилась.'
    expect(hideWith(nothing, text).text).toBe(text)
  })

  test('relatives and medicines taken for people stay', () => {
    const text = 'Дочка болеет. Мама читала Ялома, пьёт Золофт и Атараксом довольна.'
    expect(hideWith(finds(['Дочка', 'PER'], ['читала Ялома', 'PER'], ['Золофт', 'PER'], ['Атараксом', 'PER']), text).text).toBe(text)
  })

  test("the app's own instructions in English are not searched", () => {
    const { prompt } = anonymize({ system: 'Write in Markdown. Me is the user.', messages: [{ role: 'user', content: 'Them: да' }] }, [], finds(['Markdown', 'ORG'], ['Me', 'PER'], ['Them', 'PER']))
    expect(prompt.system).toBe('Write in Markdown. Me is the user.')
  })
})

describe('places and organisations', () => {
  test('small places and employers are hidden, big cities and countries stay', () => {
    const ner = finds(['Кинешме', 'LOC'], ['Москве', 'LOC'], ['Германии', 'LOC'], ['Нижнем Тагиле', 'LOC'], ['Росатоме', 'ORG'])
    const { text, back } = hideWith(ner, 'Мама в Кинешме, брат в Москве, был в Германии и Нижнем Тагиле, служит в Росатоме. Из Кинешмы, из Росатома, Нижний Тагил.')
    expect(text).toBe('Мама в ⟦G1⟧, брат в Москве, был в Германии и ⟦G2⟧, служит в ⟦O1⟧. Из ⟦G1⟧, из ⟦O1⟧, ⟦G2⟧.')
    expect(back('⟦O1⟧')).toBe('Росатоме')
  })

  test('what kind of place it is stays', () => {
    expect(hideWith(finds(['Поликлиника Литфонда', 'ORG'], ['Ленинском проспекте', 'LOC']), 'Поликлиника Литфонда на Ленинском проспекте').text).toBe('Поликлиника ⟦O1⟧ на ⟦G1⟧ проспекте')
  })

  test('addresses and numbered schools are found without the model', () => {
    expect(hideWith(nothing, 'Живу на улице Садовой, дом 5, кв. 12, раньше ул. Ленина 7. На Садовой шумно.').text).toBe(
      'Живу на улице ⟦G1⟧, дом ⟦G2⟧, кв. ⟦G3⟧, раньше ул. ⟦G4⟧ ⟦G5⟧. На ⟦G1⟧ шумно.'
    )
    expect(hideWith(nothing, 'Сын в школе № 12, дочь в 57-й школе, младший в саду «Ромашка».').text).toBe('Сын в школе ⟦O1⟧, дочь в ⟦O2⟧ школе, младший в саду «⟦O3⟧».')
  })

  test('numbers that count something stay', () => {
    const text = 'В школе 3 года травили, в больнице 2 недели, дом 2 этажа, 5 сеанс, шкала 7 из 10.'
    expect(hideWith(nothing, text).text).toBe(text)
  })
})

test('words are split the way the model was taught', () => {
  expect(tokenize('Ну :) кто-то... 1,5 и 24/7, «Лев»?!').map((t) => t.text)).toEqual(['Ну', ':)', 'кто-то', '...', '1,5', 'и', '24/7', ',', '«', 'Лев', '»', '?!'])
  expect(['Анна', 'анна', 'МГУ', 'Анна-Мария', 'John', '5', '?!', ','].map(shapeOf)).toEqual(['RU_Xx', 'RU_xx', 'RU_XX', 'RU_Xx-Xx', 'EN_Xx', 'NUM', 'PUNCT_OTHER', 'PUNCT_,'])
})

// The model is 29 MB and is not in the repository: NER_MODEL=<folder with ner.tar and navec.tar>.
const folder = process.env.NER_MODEL ?? ''
describe.skipIf(!folder || !existsSync(join(folder, 'ner.tar')))('with the real model', () => {
  const ner = folder ? loadNer(readFileSync(join(folder, 'ner.tar')), readFileSync(join(folder, 'navec.tar'))) : nothing

  test('answers as the original does', () => {
    const text = 'Мы с Викой Цой переехали из Сабурово в Тбилиси, она работает в Газпромнефти.'
    expect(ner.spans(text).map((s) => [text.slice(s.start, s.end), s.type])).toEqual([['Викой Цой', 'PER'], ['Сабурово', 'LOC'], ['Тбилиси', 'LOC'], ['Газпромнефти', 'ORG']])
    expect(ner.spans('')).toEqual([])
  })

  test('a session goes out without names', () => {
    const { text } = hideWith(ner, 'Клиент: Мы с Викой Цой переехали из Сабурово в Тбилиси. Цой работает в Газпромнефти, пьёт Золофт.')
    expect(text).toBe('Клиент: Мы с ⟦P1⟧ переехали из ⟦G1⟧ в Тбилиси. ⟦P1⟧ работает в ⟦O1⟧, пьёт Золофт.')
  })
})
