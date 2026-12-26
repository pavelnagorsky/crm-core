import { describe, expect, it } from 'vitest';
import { NOW, facts } from '../testing/fixtures.js';
import { daysData } from './salon-data.js';

describe('daysData', () => {
  it('names closed days', () => {
    expect(daysData(facts(), NOW).days.map(({ hours }) => hours)).toEqual([
      '09:00-21:00',
      'закрыто',
    ]);
  });

  it('does not call a salon without hours closed', () => {
    const data = daysData({ ...facts(), hasHours: false }, NOW);
    expect(JSON.stringify(data)).not.toContain('закрыто');
    expect(data.hours).toContain('не указаны');
  });
});
