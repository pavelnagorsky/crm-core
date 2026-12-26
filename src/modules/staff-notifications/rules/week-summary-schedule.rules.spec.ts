import { dueBrands, dueMonday } from './week-summary-schedule.rules.js';

const MINSK = 'Europe/Minsk';
const WARSAW = 'Europe/Warsaw';
const at = (iso: string) => new Date(iso);

describe('dueMonday', () => {
  it('opens at 9:00 on Monday and closes at the end of the day', () => {
    // Minsk is UTC+3.
    expect(dueMonday([MINSK], at('2026-12-21T05:59:00Z'))).toBeNull();
    expect(dueMonday([MINSK], at('2026-12-21T06:00:00Z'))).toBe('2026-12-21');
    expect(dueMonday([MINSK], at('2026-12-21T20:59:00Z'))).toBe('2026-12-21');
    expect(dueMonday([MINSK], at('2026-12-21T21:00:00Z'))).toBeNull();
  });

  it('is silent on other days', () => {
    expect(dueMonday([MINSK], at('2026-12-20T10:00:00Z'))).toBeNull();
    expect(dueMonday([MINSK], at('2026-12-22T10:00:00Z'))).toBeNull();
  });

  it('waits for the zone that is the furthest behind', () => {
    expect(dueMonday([MINSK, WARSAW], at('2026-12-21T07:59:00Z'))).toBeNull();
    expect(dueMonday([MINSK, WARSAW], at('2026-12-21T08:00:00Z'))).toBe(
      '2026-12-21',
    );
  });

  it('keeps the Monday when it is already Tuesday in another zone', () => {
    expect(
      dueMonday(
        ['Pacific/Auckland', 'America/Los_Angeles'],
        at('2026-12-21T17:00:00Z'),
      ),
    ).toBe('2026-12-21');
  });

  it('follows the clock change of the zone', () => {
    // Warsaw: UTC+1 in winter, UTC+2 from 29 March 2026.
    expect(dueMonday([WARSAW], at('2026-03-23T07:59:00Z'))).toBeNull();
    expect(dueMonday([WARSAW], at('2026-03-30T07:00:00Z'))).toBe('2026-03-30');
  });

  it('has nothing for no locations', () => {
    expect(dueMonday([], at('2026-12-21T10:00:00Z'))).toBeNull();
  });
});

it('dueBrands: each brand by its own zones', () => {
  const places = [
    { id: 'a1', brandId: 'a', timezone: MINSK },
    { id: 'b1', brandId: 'b', timezone: MINSK },
    { id: 'b2', brandId: 'b', timezone: WARSAW },
  ];
  expect(dueBrands(places, at('2026-12-21T07:00:00Z'))).toEqual([
    { brandId: 'a', monday: '2026-12-21', places: [places[0]] },
  ]);
  expect(
    dueBrands(places, at('2026-12-21T08:00:00Z')).map((row) => row.brandId),
  ).toEqual(['a', 'b']);
});
