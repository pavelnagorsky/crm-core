import { describe, expect, it } from 'vitest';
import { isForSeveral } from './is-for-several.js';

describe('isForSeveral', () => {
  it.each([
    'Хотим вдвоём на маникюр',
    'Запишите меня с дочкой',
    'Нас двое',
    'Мы с подругой хотим к вам',
    'Маникюр и педикюр одновременно',
  ])('several: %s', (text) => expect(isForSeveral([text])).toBe(true));

  it.each([
    'Запишите дочку Машу',
    'Маникюр с покрытием на завтра',
    'Меня в среду, пожалуйста',
    'Подруга посоветовала ваш салон',
  ])('one: %s', (text) => expect(isForSeveral([text])).toBe(false));
});
