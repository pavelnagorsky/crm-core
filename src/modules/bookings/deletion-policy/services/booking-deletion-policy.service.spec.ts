import { BookingStatus, Prisma, StaffKind } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../../shared/database/transactions/testing/test-database.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BookingDeletionPolicyService } from './booking-deletion-policy.service.js';

describe('BookingDeletionPolicyService', () => {
  const count = vi.fn();
  const tx = { booking: { count } } as unknown as Prisma.TransactionClient;
  const policy = new BookingDeletionPolicyService(testDb());

  beforeEach(() => vi.resetAllMocks());

  describe.each([
    'assertLocationDeletionAllowed',
    'assertBrandDeletionAllowed',
  ] as const)('%s', (method) => {
    it('allows deletion when no open bookings remain', async () => {
      count.mockResolvedValue(0);
      await expect(
        inTransaction(tx, () => policy[method]('business')),
      ).resolves.toBeUndefined();
    });

    it('returns the conflict code and exact number of blocking bookings', async () => {
      count.mockResolvedValue(3);
      const error = await inTransaction(tx, () =>
        policy[method]('business'),
      ).catch((error: unknown) => error);
      expect(error).toBeInstanceOf(AppException);
      expect(error).toMatchObject({
        errorCode: ErrorCode.BUSINESS_HAS_OPEN_BOOKINGS.code,
        message: ErrorCode.BUSINESS_HAS_OPEN_BOOKINGS.message,
        payload: { openBookingsCount: 3 },
      });
      expect((error as AppException).getStatus()).toBe(409);
    });

    it('does not permit deletion when the booking check fails', async () => {
      const error = new Error('Database unavailable');
      count.mockRejectedValue(error);
      await expect(
        inTransaction(tx, () => policy[method]('business')),
      ).rejects.toBe(error);
    });
  });

  it('counts the open bookings with a line of the asked kind only', async () => {
    count.mockResolvedValue(2);
    await expect(
      inTransaction(tx, () =>
        policy.countUpcomingBookings('location-1', StaffKind.RESOURCE),
      ),
    ).resolves.toBe(2);
    expect(count).toHaveBeenCalledWith({
      where: {
        locationId: 'location-1',
        items: { some: { staffKind: StaffKind.RESOURCE } },
        deletedAt: null,
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        endAt: { gt: expect.any(Date) },
      },
    });
  });
});
