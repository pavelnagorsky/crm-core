import { seriesDates, sessionInterval } from './series-dates.rules.js';

describe('seriesDates', () => {
  // 2026-12-01 is a Tuesday.
  const rule = { weekdays: [2, 4], startsOn: '2026-12-01', endsOn: null };

  it('takes the weekdays of the rule, both ends included', () => {
    expect(seriesDates(rule, '2026-12-01', '2026-12-10')).toEqual([
      '2026-12-01',
      '2026-12-03',
      '2026-12-08',
      '2026-12-10',
    ]);
  });

  it('never leaves the first and the last day of the series', () => {
    const ended = { ...rule, startsOn: '2026-12-03', endsOn: '2026-12-08' };
    expect(seriesDates(ended, '2026-11-01', '2027-01-01')).toEqual([
      '2026-12-03',
      '2026-12-08',
    ]);
  });

  it('is empty when the range has no day of the rule or is over', () => {
    expect(seriesDates(rule, '2026-12-04', '2026-12-07')).toEqual([]);
    expect(seriesDates(rule, '2026-12-10', '2026-12-01')).toEqual([]);
  });

  it('counts Sunday as 7', () => {
    expect(
      seriesDates({ ...rule, weekdays: [7] }, '2026-12-01', '2026-12-13'),
    ).toEqual(['2026-12-06', '2026-12-13']);
  });
});

describe('sessionInterval', () => {
  it('keeps 18:00 on the wall clock across the clock change', () => {
    const at = (date: string) =>
      sessionInterval(date, 18 * 60, 60, 'Europe/Warsaw');
    expect(at('2027-03-27')).toEqual({
      startAt: new Date('2027-03-27T17:00:00Z'),
      endAt: new Date('2027-03-27T18:00:00Z'),
    });
    expect(at('2027-03-28').startAt).toEqual(new Date('2027-03-28T16:00:00Z'));
  });
});
