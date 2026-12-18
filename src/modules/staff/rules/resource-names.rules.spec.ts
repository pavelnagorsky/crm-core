import { describe, expect, it } from 'vitest';
import { numberedResourceNames, splitNumberedName } from './resource-names.rules.js';

describe('numberedResourceNames', () => {
  it('continues the taken numbers', () => {
    expect(numberedResourceNames('Пул', 3, ['Пул 1', 'пул 2', 'Русский 7'])).toEqual([
      'Пул 3',
      'Пул 4',
      'Пул 5',
    ]);
  });

  it('starts from 1 without taken numbers', () => {
    expect(numberedResourceNames('Стол', 2, ['Стол'])).toEqual(['Стол 1', 'Стол 2']);
  });

  it('a typed number is the base of the series', () => {
    expect(numberedResourceNames('Пул 4', 2, ['Пул 9'])).toEqual(['Пул 10', 'Пул 11']);
  });

  it('one resource keeps the name as typed', () => {
    expect(numberedResourceNames(' Сауна ', 1, ['Сауна 1'])).toEqual(['Сауна']);
  });
});

describe('splitNumberedName', () => {
  it('splits a trailing number', () => {
    expect(splitNumberedName('Пул VIP 2')).toEqual({ base: 'Пул VIP', number: 2 });
    expect(splitNumberedName('Пул')).toEqual({ base: 'Пул', number: null });
  });
});
