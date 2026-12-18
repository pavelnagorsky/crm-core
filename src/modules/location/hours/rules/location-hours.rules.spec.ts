import { HoursOverride } from '../interfaces/hours-override.interface.js';
import {
  applyHoursChange,
  assertOverrideRoom,
  auditHoursOverride,
  hoursDaysFromInput,
  hoursOverrideFromInput,
} from './location-hours.rules.js';

const invalid = { errorCode: 'LOCATION_HOURS_INVALID' };

describe('location hours input', () => {
  it('reads days in minutes by weekday, 24:00 as the end of the day', () => {
    expect(
      hoursDaysFromInput([
        { weekday: 7, open: '12:00', close: '24:00' },
        { weekday: 1, open: '09:30', close: '21:00' },
      ]),
    ).toEqual([
      { weekday: 1, openMinute: 570, closeMinute: 1260 },
      { weekday: 7, openMinute: 720, closeMinute: 1440 },
    ]);
  });

  it.each([
    ['a weekday twice', [{ weekday: 1, open: '09:00', close: '18:00' }, { weekday: 1, open: '10:00', close: '19:00' }]],
    ['close before open', [{ weekday: 1, open: '18:00', close: '09:00' }]],
    ['close equal to open', [{ weekday: 1, open: '09:00', close: '09:00' }]],
    ['a weekday out of range', [{ weekday: 8, open: '09:00', close: '18:00' }]],
  ])('rejects %s', (_case, days) => {
    expect(() => hoursDaysFromInput(days)).toThrow(expect.objectContaining(invalid));
  });

  it('checks the dates of special hours against the location today', () => {
    const days = [{ weekday: 1, open: '10:00', close: '18:00' }];
    expect(
      hoursOverrideFromInput({ dateFrom: '2026-12-31', dateTo: '2027-01-01', label: '  Новый год ', days: [] }, '2026-12-18'),
    ).toEqual({ dateFrom: '2026-12-31', dateTo: '2027-01-01', label: 'Новый год', days: [] });
    expect(hoursOverrideFromInput({ dateFrom: '2026-12-01', days }, '2026-12-18').dateTo).toBeNull();
    expect(() =>
      hoursOverrideFromInput({ dateFrom: '2026-12-31', dateTo: '2026-12-30', days }, '2026-12-18'),
    ).toThrow(expect.objectContaining(invalid));
    expect(() =>
      hoursOverrideFromInput({ dateFrom: '2026-12-01', dateTo: '2026-12-17', days }, '2026-12-18'),
    ).toThrow(expect.objectContaining(invalid));
  });

  it('allows 50 upcoming special hours, not 51', () => {
    expect(() => assertOverrideRoom(49)).not.toThrow();
    expect(() => assertOverrideRoom(50)).toThrow(expect.objectContaining(invalid));
  });

  it('marks special hours without days as closed in the journal', () => {
    const entry = auditHoursOverride({ dateFrom: '2026-12-31', dateTo: null, label: null, days: [] });
    expect(entry.closed).toBe(true);
    expect(entry.days).toHaveLength(7);
    expect(entry.days[0]).toEqual({ weekday: 1, open: null, close: null });
  });
});

describe('hours after one edit', () => {
  const existing: HoursOverride = {
    id: 'holiday',
    dateFrom: '2026-12-31',
    dateTo: '2026-12-31',
    label: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    days: [],
  };
  const hours = { week: [{ weekday: 1, openMinute: 600, closeMinute: 1200 }], overrides: [existing] };

  it('replaces the week, keeps the special hours', () => {
    expect(applyHoursChange(hours, { week: [] })).toEqual({ week: [], overrides: [existing] });
  });

  it('removes special hours', () => {
    expect(applyHoursChange(hours, { deleteOverrideId: 'holiday' }).overrides).toEqual([]);
  });

  it('edits special hours in place and adds a new one as the newest', () => {
    const edited = applyHoursChange(hours, {
      override: { id: 'holiday', dateFrom: '2026-12-30', dateTo: '2026-12-31', label: null, days: [] },
    });
    expect(edited.overrides).toEqual([{ ...existing, dateFrom: '2026-12-30' }]);
    const added = applyHoursChange(hours, {
      override: { dateFrom: '2027-01-12', dateTo: null, label: null, days: [] },
    });
    expect(added.overrides).toHaveLength(2);
    expect(added.overrides[1].createdAt > existing.createdAt).toBe(true);
  });
});
