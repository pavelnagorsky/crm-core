import { StaffKind } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { RESOURCE_TERM_FORMS } from '../../location/terms/constants/term-forms.constants.js';
import { groupLinesForText } from './booking-lines-text.rules.js';

const TABLE = RESOURCE_TERM_FORMS.TABLE;

const line = (serviceTitle: string, stage = 0) => ({
  serviceTitle,
  stage,
  staffKind: StaffKind.PERSON as StaffKind,
  people: 1,
  serviceDuration: 60,
  hourly: false,
});
const resource = (
  serviceTitle: string,
  overrides: Partial<ReturnType<typeof line>> = {},
) => ({
  ...line(serviceTitle),
  staffKind: StaffKind.RESOURCE,
  hourly: true,
  serviceDuration: 120,
  ...overrides,
});
const text = (items: ReturnType<typeof line>[]) =>
  groupLinesForText(items, TABLE);

describe('groupLinesForText', () => {
  it('keeps a single line as the title', () => {
    expect(text([line('Маникюр')])).toEqual(['Маникюр']);
  });

  it('glues equal titles of one stage', () => {
    expect(text([line('Маникюр'), line('Маникюр')])).toEqual([
      'Маникюр · 2 человека',
    ]);
  });

  it('uses the Russian plural form', () => {
    const many = (n: number) =>
      text(Array.from({ length: n }, () => line('Стрижка')))[0];
    expect(many(3)).toBe('Стрижка · 3 человека');
    expect(many(5)).toBe('Стрижка · 5 человек');
    expect(many(11)).toBe('Стрижка · 11 человек');
    expect(many(12)).toBe('Стрижка · 12 человек');
    expect(many(21)).toBe('Стрижка · 21 человек');
    expect(many(22)).toBe('Стрижка · 22 человека');
  });

  it('keeps equal titles of different stages apart', () => {
    expect(text([line('Массаж', 0), line('Массаж', 1)])).toEqual([
      'Массаж',
      'Массаж',
    ]);
  });

  it('keeps the order of the first appearance', () => {
    expect(
      text([line('Маникюр'), line('Педикюр'), line('Маникюр')]),
    ).toEqual(['Маникюр · 2 человека', 'Педикюр']);
  });

  it('a resource line with guests: its length and the guests', () => {
    expect(text([resource('Сауна', { people: 6 })])).toEqual([
      'Сауна · 2 ч · 6 человек',
    ]);
  });

  it('several places of a resource count with the word of the location', () => {
    expect(text([resource('Пул'), resource('Пул')])).toEqual([
      'Пул · 2 ч · 2 стола',
    ]);
    expect(
      text(Array.from({ length: 5 }, () => resource('Пул')))[0],
    ).toBe('Пул · 2 ч · 5 столов');
  });

  it('places of another length stay apart', () => {
    expect(
      text([resource('Пул'), resource('Пул', { serviceDuration: 150 })]),
    ).toEqual(['Пул · 2 ч', 'Пул · 2 ч 30 мин']);
  });

  it('a fixed resource line shows no length', () => {
    expect(text([resource('Квест', { hourly: false })])).toEqual(['Квест']);
  });
});
