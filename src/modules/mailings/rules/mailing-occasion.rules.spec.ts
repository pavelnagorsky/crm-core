import {
  birthdayTargets,
  inWindow,
  lapsedDueDay,
  mailingWindow,
  repeatDueDay,
  repeatService,
} from './mailing-occasion.rules.js';

describe('mailingWindow', () => {
  it('goes back 3 days for a missed pass', () => {
    expect(mailingWindow('2026-12-13', '2026-01-01')).toEqual({
      from: '2026-12-10',
      to: '2026-12-13',
    });
  });

  it('never goes before the day the scenario was turned on', () => {
    expect(mailingWindow('2026-12-13', '2026-12-12')).toEqual({
      from: '2026-12-12',
      to: '2026-12-13',
    });
    expect(mailingWindow('2026-12-13', '2026-12-13')).toEqual({
      from: '2026-12-13',
      to: '2026-12-13',
    });
  });

  it('is empty when the scenario was turned on later', () => {
    expect(mailingWindow('2026-12-13', '2026-12-14')).toBeNull();
  });

  it('uses the catch-up limit without an enabled day', () => {
    expect(mailingWindow('2026-12-13', null)).toEqual({
      from: '2026-12-10',
      to: '2026-12-13',
    });
  });

  it('checks a day against the window bounds', () => {
    const window = { from: '2026-12-10', to: '2026-12-13' };
    expect(inWindow('2026-12-10', window)).toBe(true);
    expect(inWindow('2026-12-13', window)).toBe(true);
    expect(inWindow('2026-12-09', window)).toBe(false);
    expect(inWindow('2026-12-14', window)).toBe(false);
  });
});

describe('repeatService', () => {
  it('takes the shortest interval, the first one on a tie', () => {
    expect(
      repeatService([
        { serviceId: 's1', staffId: 'm1', intervalDays: 30 },
        { serviceId: 's2', staffId: 'm2', intervalDays: 21 },
        { serviceId: 's3', staffId: 'm3', intervalDays: 21 },
        { serviceId: 's4', staffId: 'm4', intervalDays: null },
      ]),
    ).toEqual({ serviceId: 's2', staffId: 'm2', intervalDays: 21 });
  });

  it('is null when no service has an interval', () => {
    expect(
      repeatService([{ serviceId: 's1', staffId: 'm1', intervalDays: null }]),
    ).toBeNull();
    expect(repeatService([])).toBeNull();
  });

  it('dates the reminder by the visit day plus the interval', () => {
    expect(repeatDueDay('2026-11-28', 21)).toBe('2026-12-19');
    expect(repeatDueDay('2026-12-20', 30)).toBe('2027-01-19');
  });
});

describe('lapsedDueDay', () => {
  it('adds N to the day the client was due', () => {
    expect(lapsedDueDay('2026-09-01', 30, 60)).toBe('2026-11-30');
  });

  it('counts from the visit day without an interval', () => {
    expect(lapsedDueDay('2026-09-01', null, 60)).toBe('2026-10-31');
  });
});

describe('birthdayTargets', () => {
  it('looks N days ahead for every day of the window', () => {
    expect(birthdayTargets({ from: '2026-05-10', to: '2026-05-11' }, 3)).toEqual([
      { day: '2026-05-10', monthDays: [513], year: 2026 },
      { day: '2026-05-11', monthDays: [514], year: 2026 },
    ]);
  });

  it('greets Feb 29 on Feb 28 in a non-leap year', () => {
    expect(birthdayTargets({ from: '2027-02-28', to: '2027-02-28' }, 0)).toEqual([
      { day: '2027-02-28', monthDays: [228, 229], year: 2027 },
    ]);
  });

  it('greets Feb 29 on its own day in a leap year', () => {
    expect(birthdayTargets({ from: '2028-02-25', to: '2028-02-26' }, 3)).toEqual([
      { day: '2028-02-25', monthDays: [228], year: 2028 },
      { day: '2028-02-26', monthDays: [229], year: 2028 },
    ]);
  });

  it('keys the next year birthdays across the new year by their year', () => {
    expect(birthdayTargets({ from: '2026-12-30', to: '2026-12-30' }, 3)).toEqual([
      { day: '2026-12-30', monthDays: [102], year: 2027 },
    ]);
  });
});
