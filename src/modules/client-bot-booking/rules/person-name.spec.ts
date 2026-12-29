import { describe, expect, it } from 'vitest';
import { profileName, typedForWhom, typedName } from './person-name.js';

describe('names of people', () => {
  it.each([
    ['Анна 🌸', 'Анна'],
    ['★ Anna-Maria ★', 'Anna-Maria'],
    ['🌸🌸', null],
    ['', null],
    ['123', null],
  ])('profile %j -> %j', (name, expected) => {
    expect(profileName(name)).toBe(expected);
  });

  it.each([
    ['  Анна   Мария ', 'Анна Мария'],
    ['а сколько стоит маникюр у вас?', null],
    ['можно завтра в 17', null],
    ['+375291234567', null],
    ['нет', null],
    ['Не надо.', null],
    ['ок', null],
    ['Нетта', 'Нетта'],
  ])('typed %j -> %j', (text, expected) => {
    expect(typedName(text)).toBe(expected);
  });

  it.each([
    ['дочь Маша, 7 лет', 'дочь Маша, 7 лет'],
    ['а это можно?', null],
    ['отмена', null],
    ['да', null],
    ['я'.repeat(101), null],
  ])('for whom %j -> %j', (text, expected) => {
    expect(typedForWhom(text)).toBe(expected);
  });
});
