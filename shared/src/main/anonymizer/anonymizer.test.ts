import { expect, test } from 'vitest'
import { anonymize, LeakError, verify, type Person } from './index'
import { restore, restorer } from './labels'

const maria: Person = { name: 'Мария', forms: ['Марии', 'Марию', 'Марией', 'Маша', 'Маше', 'Мария Иванова', 'Maria', 'Иванова', 'Ивановой'] }
const lev: Person = { name: 'Лев', forms: ['Льва', 'Львом'] }
const petr: Person = { name: 'Пётр', forms: ['Петра'] }
const people = [maria, lev, petr]

const hide = (content: string, who = people) => {
  const { prompt, restorer: r } = anonymize({ system: '', messages: [{ role: 'user', content }] }, who)
  return { text: prompt.messages[0].content, back: (s: string) => r.push(s) + r.end() }
}

test('every form of a name goes under one label, and the name comes back', () => {
  const { text, back } = hide('Говорил с Марией. Маше трудно, МАРИЮ не слышат. Мария Иванова и Maria — она же. Лев спит.')
  expect(text).toBe('Говорил с ⟦P1⟧. ⟦P1⟧ трудно, ⟦P1⟧ не слышат. ⟦P1⟧ и ⟦P1⟧ — она же. ⟦P2⟧ спит.')
  expect(back('⟦P1⟧ и ⟦P2⟧')).toBe('Мария и Лев')
})

test('labels are shared by the system prompt and all messages', () => {
  const { prompt } = anonymize(
    { system: 'Лев: сессия', messages: [{ role: 'user', content: 'Как Мария?' }, { role: 'assistant', content: 'Марии и Льва нет.' }] },
    people
  )
  expect(prompt).toEqual({
    system: '⟦P1⟧: сессия',
    messages: [{ role: 'user', content: 'Как ⟦P2⟧?' }, { role: 'assistant', content: '⟦P2⟧ и ⟦P1⟧ нет.' }]
  })
})

test('a name inside another word stays, one next to a hyphen, tag or underscore does not', () => {
  expect(hide('Левый берег, рельеф, Марияж').text).toBe('Левый берег, рельеф, Марияж')
  expect(hide('Анна-Мария title="Мария" **Лев** Мария_2').text).toBe('Анна-⟦P1⟧ title="⟦P1⟧" **⟦P2⟧** ⟦P1⟧_2')
})

test('ё, letters stored in two parts and invisible characters do not hide a name from the search', () => {
  expect(hide('Петр, Пётр, Пе\u0308тр, Ма\u00adрия, Ма\u200bрия').text).toBe('⟦P1⟧, ⟦P1⟧, ⟦P1⟧, ⟦P2⟧, ⟦P2⟧')
  const andrey = { name: 'Андрей', forms: [] }
  expect(hide('Андрей'.normalize('NFD'), [andrey]).text).toBe('⟦P1⟧')
})

test('a full name split by a line break or written with initials is one name', () => {
  const ivanov = { name: 'Иванов И. П.', forms: ['Анна Ли'] }
  expect(hide('Иванов И.П. и Иванов И. П., Анна\nЛи', [ivanov]).text).toBe('⟦P1⟧. и ⟦P1⟧., ⟦P1⟧')
})

test('contacts are hidden and come back as they were written', () => {
  const { text, back } = hide('Пиши на maria.i@mail.ru или +7 (916) 123-45-67, он же 8 916 123 45 67. Канал https://t.me/masha_i. Ник @masha_iv, t.me/masha')
  expect(text).toBe('Пиши на ⟦E1⟧ или ⟦T1⟧, он же ⟦T1⟧. Канал ⟦L1⟧. Ник ⟦H1⟧, ⟦L2⟧')
  expect(back('⟦E1⟧ ⟦T1⟧ ⟦L1⟧ ⟦H1⟧')).toBe('maria.i@mail.ru +7 (916) 123-45-67 https://t.me/masha_i @masha_iv')
})

test('phone numbers of other countries are hidden too', () => {
  for (const n of ['+995 599 12 34 56', '599 12 34 56', '+49 30 1234567', '+1-202-555-0143', '89161234567']) {
    expect(hide(`звони ${n}, жду`).text).toBe('звони ⟦T1⟧, жду')
  }
})

test('dates, times, sums and citations are not contacts', () => {
  const text = '2026-12-22 14:30, 22.12.2026 10, [00:21:05] Me: 15 000 рублей, 2019-2024, [сессия](meeting://m12), $20'
  expect(hide(text).text).toBe(text)
  expect(hide('22.12.2026 599123456').text).toBe('22.12.2026 ⟦T1⟧')
})

test('our own brackets in the text are not taken for a label', () => {
  const { text, back } = hide('⟦P1⟧ написала Мария')
  expect(text).toBe('[P1] написала ⟦P1⟧')
  expect(back('[P1] ⟦P1⟧')).toBe('[P1] Мария')
})

test('a label the model made up is nobody', () => {
  expect(hide('Мария').back('⟦P1⟧ и ⟦P7⟧ и ⟦E1⟧')).toBe('Мария и ⟦P7⟧ и ⟦E1⟧')
})

test('small changes the model makes to a label are forgiven', () => {
  const labels = new Map([['⟦P1⟧', 'Мария'], ['⟦T1⟧', '123']])
  expect(restore('⟦ P1 ⟧ ⟦p1⟧ ⟦Р1⟧ ⟦Т 1⟧', labels)).toBe('Мария Мария Мария 123')
})

test('a reply cut anywhere comes back the same', () => {
  const labels = new Map([['⟦P1⟧', 'Мария'], ['⟦P12⟧', 'Лев']])
  const reply = '**⟦P1⟧** и ⟦P12⟧, [⟦P1⟧, сессия](meeting://m3). ⟦ не метка ⟧ ⟦P9⟧ ⟦⟦P1⟧ ⟦ P12 ⟧ конец ⟦P1'
  const whole = restore(reply, labels)
  const play = (pieces: string[]) => {
    const r = restorer(labels)
    return pieces.map((p) => r.push(p)).join('') + r.end()
  }
  for (let i = 0; i <= reply.length; i++)
    for (let j = i; j <= reply.length; j++) expect(play([reply.slice(0, i), reply.slice(i, j), reply.slice(j)])).toBe(whole)
  expect(play([...reply])).toBe(whole)
})

test('nothing is held back that cannot become a label', () => {
  const r = restorer(new Map())
  expect(r.push('Просто текст')).toBe('Просто текст')
  expect(r.push(' ⟦ это уже точно не метка')).toBe(' ⟦ это уже точно не метка')
})

test('the last look finds what the search let through', () => {
  expect(() => verify(['Позвонить Марии'], people)).toThrow(LeakError)
  expect(() => verify(['Анна Ли пришла'], [{ name: 'Анна Ли', forms: [] }])).toThrow('Анна Ли')
  expect(() => verify(['адрес a@b.ru'], people)).toThrow(LeakError)
  expect(() => verify(['⟦P1⟧ пришла, левый берег', 'Анна ⟦P1⟧ Ли', '- Анна\n- Ли'], [...people, { name: 'Анна Ли', forms: [] }])).not.toThrow()
})

test('a long chat with many people is quick', () => {
  const crowd = Array.from({ length: 500 }, (_, i) => ({ name: `Имя${i}`, forms: Array.from({ length: 20 }, (_, j) => `Имя${i}форма${j}`) }))
  const text = 'Сегодня говорили про работу, Имя7форма3 звонила по номеру +7 916 123-45-67. '.repeat(4000)
  const started = performance.now()
  expect(hide(text, crowd).text).toContain('⟦P1⟧ звонила по номеру ⟦T1⟧')
  expect(performance.now() - started).toBeLessThan(3000)
})
