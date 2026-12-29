import { HttpStatus, Injectable } from '@nestjs/common';
import { BookingStatus, Prisma, StaffKind } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';

@Injectable()
export class BookingDeletionPolicyService {
  constructor(private readonly db: DatabaseService) {}

  async assertLocationDeletionAllowed(locationId: string): Promise<void> {
    await this.assertNoOpenBookings({ locationId });
  }

  async assertBrandDeletionAllowed(brandId: string): Promise<void> {
    await this.assertNoOpenBookings({ location: { brandId, deletedAt: null } });
  }

  /**
   * Open bookings of the location with a line of `staffKind` that have not ended yet: what turning booking to people
   * or renting places off would leave behind (docs/location-features-api.md). Run under the location row lock.
   */
  countUpcomingBookings(
    locationId: string,
    staffKind: StaffKind,
  ): Promise<number> {
    return this.db.booking.count({
      where: this.openWhere({ locationId, items: { some: { staffKind } } }),
    });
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
  ): Promise<void> {
    const openBookingsCount = await this.db.booking.count({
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
