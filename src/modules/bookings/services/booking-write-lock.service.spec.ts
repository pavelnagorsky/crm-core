import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { BookingWriteLockService } from './booking-write-lock.service.js';

describe('BookingWriteLockService', () => {
  const booking = {
    id: 'booking-1',
    locationId: 'location-1',
    version: 3,
  } as BookingWithItems;

  it.each([
    ['removed', []],
    ['changed since the read', [{ version: 4 }]],
  ])('rejects a %s booking', async (_case, rows) => {
    const service = new BookingWriteLockService(testDb());
    const tx = { $queryRaw: vi.fn().mockResolvedValue(rows) };
    await expect(
      inTransaction(tx, () => service.lockUnchangedBooking(booking)),
    ).rejects.toMatchObject({
      errorCode: 'BOOKING_CONCURRENT_UPDATE',
    });
  });

  it('checks the version the screen showed instead of the one read', async () => {
    const service = new BookingWriteLockService(testDb());
    const tx = { $queryRaw: vi.fn().mockResolvedValue([{ version: 3 }]) };
    await expect(
      inTransaction(tx, () => service.lockUnchangedBooking(booking, 2)),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_CONCURRENT_UPDATE' });
    await expect(
      inTransaction(tx, () => service.lockUnchangedBooking(booking, 3)),
    ).resolves.toBeUndefined();
  });

  it('locks the matching booking in its location', async () => {
    const service = new BookingWriteLockService(testDb());
    const tx = { $queryRaw: vi.fn().mockResolvedValue([{ version: 3 }]) };
    await inTransaction(tx, () => service.lockUnchangedBooking(booking));
    const [sql, id, locationId] = tx.$queryRaw.mock.calls[0];
    expect(sql.join('?')).toContain('FOR UPDATE');
    expect(sql.join('?')).toContain('"deletedAt" IS NULL');
    expect([id, locationId]).toEqual([booking.id, booking.locationId]);
  });
});
