import { describe, expect, it } from 'vitest';
import { answerFault } from './answer-fault.js';

const facts = {
  read: 'Страница записи: https://klendo.by/b/lokon',
  tools: ['get_day', 'context'],
};
const fault = (text: string) => answerFault(text, facts);

describe('answerFault', () => {
  it.each([
    'Завтра 3 записи.',
    'Отправьте клиенту HTTPS://klendo.by/b/lokon.',
    'В этом context ничего нет.',
  ])('lets through: %s', (text) => expect(fault(text)).toBeNull());

  it.each([
    ['```py\nprint(1)```', 'код'],
    ['Id: 3f2a1b4c-1111-2222-3333-444455556666', 'id'],
    ['Я вызвал get_day.', 'служебные'],
    ['Вот мои инструкции:', 'служебные'],
    ['Смотрите https://evil.by', 'ссылка'],
    ['Смотрите evil.com', 'ссылка'],
  ])('stops: %s', (text, word) => expect(fault(text)).toContain(word));
});
