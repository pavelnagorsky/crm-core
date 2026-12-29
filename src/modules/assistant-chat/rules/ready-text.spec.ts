import { splitReadyText } from './ready-text.js';

const MESSAGE = 'Анна, здравствуйте! Есть время завтра в 14:00, записать вас?';

describe('splitReadyText', () => {
  it.each([
    [`Анна не была 5 недель.\n\n«${MESSAGE}»`, 'Анна не была 5 недель.'],
    [`Трое.\n\nГотовый текст: «${MESSAGE}»`, 'Трое.'],
    [`Трое.\n\n> «${MESSAGE}»\n`, 'Трое.'],
    [
      `Приглашение:\n«${MESSAGE}»\n\nМогу составить другое.`,
      'Могу составить другое.',
    ],
    [`**Текст:**\n«${MESSAGE}»`, 'Готовый текст:'],
    [`«${MESSAGE}»`, 'Готовый текст:'],
    [`Можно написать так: «${MESSAGE}»`, 'Готовый текст:'],
  ])('%j: the message goes apart', (answer, markdown) => {
    expect(splitReadyText(answer)).toEqual({
      markdown,
      copy: { label: 'Скопировать текст', text: MESSAGE },
    });
  });

  it('keeps the quotes inside the message', () => {
    const text = 'Анна, салон «STUDIO 12» ждёт вас завтра!';
    expect(splitReadyText(`«${text}»`).copy?.text).toBe(text);
  });

  it.each([
    'Завтра 3 записи.',
    'Услуга называется «Маникюр».',
    '«Маникюр»',
    'Последний отзыв, Анна, 2 из 5: «Мастер опоздал на полчаса, больше не приду».',
    '«Маникюр с покрытием» и «Педикюр с покрытием»',
    `Напишите ей: «${MESSAGE}» - и ждите ответа.`,
    `«${'а'.repeat(257)}»`,
    '',
  ])('%j: stays as it is', (answer) => {
    expect(splitReadyText(answer)).toEqual({ markdown: answer, copy: null });
  });
});
