import { describe, expect, it } from 'vitest';
import { todayText } from './place-screens.js';

const hours = { openMinute: 600, closeMinute: 1260 };

describe('todayText', () => {
  it.each([
    [null, 700, 'Сегодня закрыто'],
    [hours, 500, 'Сегодня с 10:00 до 21:00'],
    [hours, 700, 'Сегодня до 21:00'],
    [hours, 1260, 'Сегодня уже закрыто'],
    [{ openMinute: 600, closeMinute: 1440 }, 700, 'Сегодня до 00:00'],
  ])('%j at %i', (day, minute, expected) => {
    expect(todayText(day, minute)).toBe(expected);
  });
});
