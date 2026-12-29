import { HttpStatus, Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';

@Injectable()
export class BookingWriteLockService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Locks the booking row; 409 when its version is not `expectedVersion`. Staff requests pass the
   * version their screen showed, so a second editor cannot overwrite the first. Without it the
   * version of `booking` is checked: the change did not slip in between the read and the lock.
   */
  async lockUnchangedBooking(
    booking: Pick<BookingWithItems, 'id' | 'locationId' | 'version'>,
    expectedVersion: number = booking.version,
  ): Promise<void> {
    requireTransaction();
    const rows = await this.db.$queryRaw<
      { version: number }[]
    >`SELECT "version" FROM "Booking" WHERE "id" = ${booking.id} AND "locationId" = ${booking.locationId} AND "deletedAt" IS NULL FOR UPDATE`;
    if (!rows[0] || rows[0].version !== expectedVersion) {
      throw new AppException(
        ErrorCode.BOOKING_CONCURRENT_UPDATE,
        HttpStatus.CONFLICT,
      );
    }
  }
}
