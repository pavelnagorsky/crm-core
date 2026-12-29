import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { cardBooking } from '../testing/card-booking.js';
import { StaffNoticeReader } from './staff-notice-reader.service.js';

describe('StaffNoticeReader', () => {
  it('several bookings in one read, in the order they were asked for', async () => {
    const row = (id: string) => ({ ...cardBooking({ id }), deletedAt: null });
    const bookings = { findMany: vi.fn(async () => [row('b1'), row('b3')]) };
    const reader = new StaffNoticeReader(
      testDb(),
      bookings as never,
      {} as never,
      {} as never,
    );
    const found = await reader.bookingList(['b3', 'gone', 'b1']);
    expect(found.map((booking) => booking.id)).toEqual(['b3', 'b1']);
    expect(bookings.findMany).toHaveBeenCalledOnce();
  });

  it('the cards that exist already', async () => {
    const findMany = vi.fn(async () => [{ dedupeKey: 'a' }]);
    const reader = new StaffNoticeReader(
      testDb({ telegramCard: { findMany } }),
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(reader.takenCardKeys(['a', 'b'])).resolves.toEqual(
      new Set(['a']),
    );
    await expect(reader.takenCardKeys([])).resolves.toEqual(new Set());
    expect(findMany).toHaveBeenCalledOnce();
  });
});
