import { Injectable } from '@nestjs/common';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../database/database.service.js';

/**
 * Whether the last message about a visit found its client. A mark of delivery, not a change of the booking: neither its
 * version nor `updatedAt` moves, staff who have the booking open lose nothing.
 */
@Injectable()
export class BookingReachService {
  constructor(private readonly db: DatabaseService) {}

  async markNotReached(bookingId: string, now = new Date()): Promise<void> {
    requireTransaction();
    await this.db
      .$executeRaw`UPDATE "Booking" SET "clientNotReachedAt" = ${now} WHERE "id" = ${bookingId}`;
  }

  /** A later message got through. */
  async markReached(bookingId: string): Promise<void> {
    await this.db
      .$executeRaw`UPDATE "Booking" SET "clientNotReachedAt" = NULL WHERE "id" = ${bookingId} AND "clientNotReachedAt" IS NOT NULL`;
  }
}
