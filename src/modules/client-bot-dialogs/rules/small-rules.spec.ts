import { describe, expect, it } from 'vitest';
import { facts } from '../testing/fixtures.js';
import { findServices } from './find-services.js';
import { isGreeting } from './is-greeting.js';
import { refsOf } from './refs.js';

describe('isGreeting', () => {
  it.each([
    'Здравствуйте!',
    'привет 👋',
    'Добрый день',
    'Привет, добрый вечер',
  ])('is: %s', (text) => expect(isGreeting([text])).toBe(true));

  it.each(['Привет, хочу на маникюр', 'Добрый', '👋', 'приветствие'])(
    'is not: %s',
    (text) => expect(isGreeting([text])).toBe(false),
  );

  it('is not when one of the texts is a question', () => {
    expect(isGreeting(['Привет', 'Сколько стоит?'])).toBe(false);
    expect(isGreeting([])).toBe(false);
  });
});

describe('refsOf', () => {
  it('names a record the same in every set and lengthens twins', () => {
    const one = refsOf(['aaaa1111-0'], 's');
    expect(one.get('aaaa1111-0')).toBe('saaaa');
    const twins = refsOf(['aaaa1111-0', 'aaaa2222-0', 'aaaa1111-0'], 's');
    expect([...twins.values()]).toEqual(['saaaa1', 'saaaa2']);
  });
});

describe('findServices', () => {
  const titles = (query: string) =>
    findServices(facts().services, query).map(({ title }) => title);

  it('forgives endings and prefers the title', () => {
    expect(titles('маникюра')).toEqual(['Маникюр']);
    expect(titles('аренду зала')).toEqual(['Аренда зала']);
  });

  it('finds nothing for nothing', () => {
    expect(titles('!')).toEqual([]);
    expect(titles('массаж')).toEqual([]);
  });
});
