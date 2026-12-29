import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { BookingCalendarReadService } from './booking-calendar-read.service.js';

function item(
  bookingId: string,
  staffId: string,
  startAt: string,
  endAt: string,
) {
  return {
    staffId,
    staffName: staffId === 'anna' ? 'Анна' : 'Ира',
    startAt: new Date(startAt),
    endAt: new Date(endAt),
    booking: {
      id: bookingId,
      number: bookingId === 'b1' ? 1042 : 1043,
      clientFirstName: 'Жанна',
      clientLastName: 'Борисова ',
    },
  };
}

function setup(rows: ReturnType<typeof item>[]) {
  const db = { bookingItem: { findMany: vi.fn().mockResolvedValue(rows) } };
  const service = new BookingCalendarReadService(
    testDb(db),
    {} as never,
    {} as never,
    {} as never,
  );
  return { service, db };
}

describe('BookingCalendarReadService.visitsOverlapping', () => {
  it('asks only for live visits inside the stretches, by staff or the whole location', async () => {
    const { service, db } = setup([]);
    const stretch = {
      startAt: new Date('2026-12-10T11:00:00.000Z'),
      endAt: new Date('2026-12-10T13:00:00.000Z'),
    };
    await service.visitsOverlapping('location', [
      { ...stretch, staffId: 'anna' },
      { ...stretch, staffId: null },
    ]);
    const { where } = db.bookingItem.findMany.mock.calls[0][0];
    expect(where.booking).toEqual({
      deletedAt: null,
      groupSessionId: null,
      status: { in: ['PENDING', 'CONFIRMED', 'COMPLETED', 'NO_SHOW'] },
    });
    expect(where.OR).toEqual([
      {
        startAt: { lt: stretch.endAt },
        endAt: { gt: stretch.startAt },
        staffId: 'anna',
      },
      { startAt: { lt: stretch.endAt }, endAt: { gt: stretch.startAt } },
    ]);
  });

  it('gives one row per visit and staff member, by start time', async () => {
    const { service } = setup([
      item('b2', 'ira', '2026-12-10T12:00:00.000Z', '2026-12-10T12:30:00.000Z'),
      item(
        'b1',
        'anna',
        '2026-12-10T11:00:00.000Z',
        '2026-12-10T11:30:00.000Z',
      ),
      item(
        'b1',
        'anna',
        '2026-12-10T11:30:00.000Z',
        '2026-12-10T12:15:00.000Z',
      ),
    ]);
    const conflicts = await service.visitsOverlapping('location', [
      {
        staffId: null,
        startAt: new Date('2026-12-10T11:00:00.000Z'),
        endAt: new Date('2026-12-10T13:00:00.000Z'),
      },
    ]);
    expect(conflicts).toEqual({
      total: 2,
      bookingIds: ['b1', 'b2'],
      items: [
        {
          bookingId: 'b1',
          number: 1042,
          startAt: new Date('2026-12-10T11:00:00.000Z'),
          endAt: new Date('2026-12-10T12:15:00.000Z'),
          clientName: 'Жанна Борисова',
          staffId: 'anna',
          staffName: 'Анна',
        },
        expect.objectContaining({ bookingId: 'b2', staffId: 'ira' }),
      ],
    });
  });

  it('asks nothing for a block without time', async () => {
    const { service, db } = setup([]);
    await expect(service.visitsOverlapping('location', [])).resolves.toEqual({
      items: [],
      total: 0,
      bookingIds: [],
    });
    expect(db.bookingItem.findMany).not.toHaveBeenCalled();
  });
});
