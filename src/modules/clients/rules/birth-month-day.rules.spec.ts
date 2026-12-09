import {
  ageOn,
  birthMonthDay,
  birthdayWindowMonthDays,
  nextBirthday,
} from './birth-month-day.rules.js';
import { ClientBirthdayWindow } from '../enums/client-birthday-window.enum.js';

const date = (value: string) => new Date(`${value}T00:00:00.000Z`);

describe('birthMonthDay', () => {
  it('returns MMDD from the UTC calendar date', () => {
    expect(birthMonthDay(date('1992-02-29'))).toBe(229);
  });

  it('returns null without a birth date', () => {
    expect(birthMonthDay(null)).toBeNull();
  });
});

describe('birthdayWindowMonthDays', () => {
  it('takes 7 days from today for a week', () => {
    expect(
      birthdayWindowMonthDays('2026-12-08', ClientBirthdayWindow.WEEK),
    ).toEqual([1208, 1209, 1210, 1211, 1212, 1213, 1214]);
  });

  it('crosses the year end', () => {
    expect(
      birthdayWindowMonthDays('2026-12-29', ClientBirthdayWindow.WEEK),
    ).toEqual([1229, 1230, 1231, 101, 102, 103, 104]);
  });

  it('brings 29 February along with the 28th in a year without it', () => {
    expect(
      birthdayWindowMonthDays('2027-02-27', ClientBirthdayWindow.WEEK),
    ).toContain(229);
    expect(
      birthdayWindowMonthDays('2028-03-01', ClientBirthdayWindow.WEEK),
    ).not.toContain(229);
  });

  it('takes 30 days for a month', () => {
    expect(
      birthdayWindowMonthDays('2026-12-08', ClientBirthdayWindow.MONTH),
    ).toHaveLength(30);
  });
});

describe('nextBirthday and ageOn', () => {
  it('is today on the birthday and counts the new age', () => {
    expect(nextBirthday(date('1990-12-08'), '2026-12-08')).toBe('2026-12-08');
    expect(ageOn(date('1990-12-08'), '2026-12-08')).toBe(36);
  });

  it('moves to next year after the birthday', () => {
    expect(nextBirthday(date('1990-03-01'), '2026-12-08')).toBe('2027-03-01');
    expect(ageOn(date('1990-12-09'), '2026-12-08')).toBe(35);
  });

  it('celebrates 29 February on the 28th in other years', () => {
    expect(nextBirthday(date('2000-02-29'), '2026-12-08')).toBe('2027-02-28');
    expect(nextBirthday(date('2000-02-29'), '2027-12-08')).toBe('2028-02-29');
    expect(ageOn(date('2000-02-29'), '2027-02-28')).toBe(27);
  });

  it('is null without a birth date', () => {
    expect(nextBirthday(null, '2026-12-08')).toBeNull();
    expect(ageOn(null, '2026-12-08')).toBeNull();
  });
});
