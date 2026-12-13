import { Prisma } from '@prisma/client';
import {
  addMonthsToDay,
  levelForSpend,
  levelReviewDay,
  levelWindow,
} from './bonus-level.rules.js';

const d = (value: string) => new Prisma.Decimal(value);

describe('bonus level rules', () => {
  it('moves days by months, clamping the day', () => {
    expect(addMonthsToDay('2026-03-31', -1)).toBe('2026-02-28');
    expect(levelReviewDay('2028-02-29')).toBe('2029-02-28');
  });

  it('counts (today - 12 months, today] in the brand zone', () => {
    const window = levelWindow('2026-12-13', new Date('2025-01-01'), 'Europe/Minsk');
    expect(window.from.toISOString()).toBe('2025-12-13T21:00:00.000Z');
    expect(window.to.toISOString()).toBe('2026-12-13T21:00:00.000Z');
  });

  it('starts the window not before «Учитывать покупки с»', () => {
    const window = levelWindow('2026-12-13', new Date('2026-06-01'), 'Europe/Minsk');
    expect(window.from.toISOString()).toBe('2026-05-31T21:00:00.000Z');
  });

  it('gives the level with the highest threshold not above the sum', () => {
    const levels = [
      { id: 'base', threshold: d('0') },
      { id: 'silver', threshold: d('500') },
      { id: 'gold', threshold: d('1500') },
    ];
    expect(levelForSpend(levels, d('499.99')).id).toBe('base');
    expect(levelForSpend(levels, d('500')).id).toBe('silver');
    expect(levelForSpend(levels, d('9000')).id).toBe('gold');
  });
});
