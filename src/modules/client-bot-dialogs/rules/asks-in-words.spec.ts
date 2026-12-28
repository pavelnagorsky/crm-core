import { describe, expect, it } from 'vitest';
import { asksInWords } from './asks-in-words.js';

describe('asksInWords', () => {
  it.each([
    'Сколько стоит мужская стрижка?',
    'Почем окрашивание?',
    'цена женской стрижки?',
    'Сколько длится педикюр?',
    'Хочу купить подарочный сертификат',
    'А детей стрижёте?',
    'Кто делает педикюр?',
    'Есть скидки?',
  ])('a question: %s', (text) => expect(asksInWords([text])).toBe(true));

  it.each([
    'Запишите на маникюр, и сколько стоит?',
    'Сколько стоит маникюр завтра вечером?',
    'Маникюр в 15:00, цена?',
    'Хочу маникюр',
    'Завтра стрижёте?',
    'Запишите по сертификату',
  ])('a visit: %s', (text) => expect(asksInWords([text])).toBe(false));
});
