import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { LocationHours } from '../interfaces/location-hours.interface.js';
import { LocationHoursService } from './location-hours.service.js';

describe('LocationHoursService', () => {
  const day = (weekday: number) => ({ weekday, openMinute: 600, closeMinute: 1200 });
  const hours: LocationHours = {
    week: [1, 2, 3, 4, 5].map(day),
    overrides: [
      {
        id: 'holidays',
        dateFrom: '2026-12-31',
        dateTo: '2027-01-02',
        label: 'Праздники',
        createdAt: '2026-12-01T00:00:00.000Z',
        days: [],
      },
      {
        id: 'short-friday',
        dateFrom: '2027-01-08',
        dateTo: '2027-01-08',
        label: null,
        createdAt: '2026-12-01T00:00:00.000Z',
        days: [day(5)],
      },
    ],
  };
  const service = Object.assign(
    new LocationHoursService(testDb(), {} as never, {} as never),
    { read: async () => hours },
  );

  it('lists the dates special hours close, not the weekend of the usual week', async () => {
    // 2027-01-03 is a Sunday: no hours in the week, yet the location is not closed for everyone.
    expect(await service.closedDates('location', '2026-12-30', '2027-01-09')).toEqual([
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
  });

  it('has no closed dates outside special hours', async () => {
    expect(await service.closedDates('location', '2027-01-04', '2027-01-08')).toEqual([]);
  });
});
