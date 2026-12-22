import { expect, test } from 'vitest'
import { hide, LeakError, personOf, verify } from './index'
import { allowedForms, hiddenWord, shownForms, unsureWords } from './words'

const ask = (text: string) => ({ system: '', messages: [{ role: 'user' as const, content: text }] })
const sent = (text: string, words: string[]) => hide(ask(text), words.map(hiddenWord)).prompt.messages[0].content

test('a word to hide is hidden in every case, a place among them', () => {
  expect(sent('Из Сабурова в Сабурово, о Сабурове', ['Сабурово'])).toBe('Из ⟦X1⟧ в ⟦X1⟧, о ⟦X1⟧')
  expect(sent('Видел Островского и Островских', ['Островский'])).toBe('Видел ⟦P1⟧ и ⟦P1⟧')
  expect(sent('в «Синей птице» и Синюю Птицу', ['Синяя птица'])).toBe('в «⟦X1⟧» и ⟦X1⟧')
})

test('capitals count only for a word typed with one', () => {
  expect(sent('Мороз пришёл в мороз', ['Мороз'])).toBe('⟦X1⟧ пришёл в мороз')
  expect(sent('Мороз пришёл в мороз', ['мороз'])).toBe('⟦X1⟧ пришёл в ⟦X1⟧')
})

test('the forms shown are the ones hidden', () => {
  for (const w of ['Вика', 'Островский', 'Сабурово', 'Дрынза', 'мороз']) {
    const forms = shownForms(w)
    expect(forms[0]).toBe(w)
    expect(forms.length).toBeGreaterThan(4)
    for (const f of forms) expect(sent(`x ${f} y`, [w])).toMatch(/^x ⟦[PX]1⟧ y$/)
  }
  expect(shownForms('Сабурово')).toEqual(['Сабурово', 'Сабурова', 'Сабурову', 'Сабуровом', 'Сабурове'])
  expect(shownForms('ООО Ромашка')).toEqual(['ООО Ромашка'])
})

test('a phrase is hidden whole, not word by word', () => {
  expect(sent('Работаю в ООО Ромашка. Ромашка цвела', ['ООО Ромашка'])).toBe('Работаю в ⟦X1⟧. Ромашка цвела')
})

test('words worth asking about', () => {
  const none = new Set<string>()
  const text = `- Поругалась с Дрынзой
Them: Мы были в Хвалово. Потом поехали в Москву, пью Золофт.
Me: Как Вы? А Дрынза что?
Them: Сказал: «Приходи». Работаю в Синей Птице, ⟦P1⟧ тоже. Жду Рождества и КПТ.`
  expect(unsureWords(text, none)).toEqual(['Дрынза', 'Хвалово', 'Синей Птице'])
  expect(unsureWords(text, allowedForms(['Дрынза', 'Синяя Птица']))).toEqual(['Хвалово'])
  expect(unsureWords('Подписан на Лабковского', none)).toEqual(['Лабковский'])
  expect(unsureWords('Был один Тополь. Растёт тополь.', none)).toEqual([])
})

test('a word that is no name does not uncover a person of that name', () => {
  const no = allowedForms(['Роман'])
  const out = hide(ask('Роман и Романа'), [personOf('Роман')], undefined, no)
  expect(out.prompt.messages[0].content).toBe('⟦P1⟧ и ⟦P1⟧')
})

test('the last look lets a word through only when told to', () => {
  const people = [{ name: 'Мороз', forms: ['Мороза'] }]
  expect(() => verify(['нет Мороза'], people)).toThrow(LeakError)
  expect(() => verify(['нет Мороза'], people, allowedForms(['Мороз']))).not.toThrow()
  expect(() => verify(['a@b.ru'], [], allowedForms(['a@b.ru']))).not.toThrow()
})
