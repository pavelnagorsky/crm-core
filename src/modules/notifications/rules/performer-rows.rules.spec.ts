import { StaffKind } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { performerRows, personNames } from './performer-rows.rules.js';

const LABELS = { [StaffKind.PERSON]: 'Мастер', [StaffKind.RESOURCE]: 'Стол' };
const LINES = [
  { staffName: 'Анна', staffKind: StaffKind.PERSON },
  { staffName: 'Пул 3', staffKind: StaffKind.RESOURCE },
  { staffName: 'Анна', staffKind: StaffKind.PERSON },
  { staffName: 'Мария', staffKind: StaffKind.PERSON },
];

describe('performerRows', () => {
  it('gives a row per kind with its own word', () => {
    expect(performerRows(LINES, LABELS)).toEqual([
      { label: 'Мастер', names: 'Анна, Мария' },
      { label: 'Стол', names: 'Пул 3' },
    ]);
  });

  it('gives one row for a booking only on a resource', () => {
    expect(performerRows([LINES[1]], LABELS)).toEqual([
      { label: 'Стол', names: 'Пул 3' },
    ]);
  });
});

describe('personNames', () => {
  it('lists people once and skips resources', () => {
    expect(personNames(LINES)).toEqual(['Анна', 'Мария']);
  });

  it('is empty for a booking only on a resource', () => {
    expect(personNames([LINES[1]])).toEqual([]);
  });
});
