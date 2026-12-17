import { describe, expect, it } from 'vitest';
import { groupLinesForText } from './booking-lines-text.rules.js';

const line = (serviceTitle: string, stage = 0) => ({ serviceTitle, stage });

describe('groupLinesForText', () => {
  it('keeps a single line as the title', () => {
    expect(groupLinesForText([line('Маникюр')])).toEqual(['Маникюр']);
  });

  it('glues equal titles of one stage', () => {
    expect(groupLinesForText([line('Маникюр'), line('Маникюр')])).toEqual([
      'Маникюр · 2 человека',
    ]);
  });

  it('uses the Russian plural form', () => {
    const many = (n: number) =>
      groupLinesForText(Array.from({ length: n }, () => line('Стрижка')))[0];
    expect(many(3)).toBe('Стрижка · 3 человека');
    expect(many(5)).toBe('Стрижка · 5 человек');
    expect(many(11)).toBe('Стрижка · 11 человек');
    expect(many(12)).toBe('Стрижка · 12 человек');
    expect(many(21)).toBe('Стрижка · 21 человек');
    expect(many(22)).toBe('Стрижка · 22 человека');
  });

  it('keeps equal titles of different stages apart', () => {
    expect(
      groupLinesForText([line('Массаж', 0), line('Массаж', 1)]),
    ).toEqual(['Массаж', 'Массаж']);
  });

  it('keeps the order of the first appearance', () => {
    expect(
      groupLinesForText([
        line('Маникюр'),
        line('Педикюр'),
        line('Маникюр'),
      ]),
    ).toEqual(['Маникюр · 2 человека', 'Педикюр']);
  });
});
