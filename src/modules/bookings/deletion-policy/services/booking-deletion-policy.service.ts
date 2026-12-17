import { HttpStatus, Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';

@Injectable()
export class BookingDeletionPolicyService {
  async assertLocationDeletionAllowed(
    locationId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.assertNoOpenBookings({ locationId }, tx);
  }

  async assertBrandDeletionAllowed(
    brandId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.assertNoOpenBookings(
      { location: { brandId, deletedAt: null } },
      tx,
    );
  }

  /**
   * Open bookings of the location that have not ended yet: what turning booking to people off would leave behind
   * (docs/location-features-api.md). Run under the location row lock.
   */
  countUpcomingBookings(
    locationId: string,
    tx: Prisma.TransactionClient,
  ): Promise<number> {
    return tx.booking.count({ where: this.openWhere({ locationId }) });
  }

  private openWhere(scope: Prisma.BookingWhereInput): Prisma.BookingWhereInput {
    return {
      ...scope,
      deletedAt: null,
      status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
      endAt: { gt: new Date() },
    };
  }

  private async assertNoOpenBookings(
    scope: Prisma.BookingWhereInput,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const openBookingsCount = await tx.booking.count({
      where: this.openWhere(scope),
    });
    if (openBookingsCount > 0) {
      throw new AppException(
        ErrorCode.BUSINESS_HAS_OPEN_BOOKINGS,
        HttpStatus.CONFLICT,
        { openBookingsCount },
      );
    }
  }
}
