import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Prisma } from '@prisma/client';

/** A booking taken off an abonement: what the void dialog lists. */
export interface ReleasedSaleBooking {
  bookingId: string;
  startAt: Date;
  serviceTitle: string;
}

/**
 * Takes the future bookings off the abonements of a voided sale
 * (docs/loyalty-stage3-api.md, section 5, «Снятие с абонемента»).
 *
 * `BookingsFacade` lives in BookingsModule, which imports OrdersModule, so OrdersModule cannot
 * import it back. The facade is looked up in the application at the first call instead of
 * being injected, and loaded lazily: no module import cycle and no file import cycle.
 */
@Injectable()
export class OrderAbonementReleaseService {
  constructor(private readonly moduleRef: ModuleRef) {}

  /** Releases the future bookings of one abonement in the caller's transaction. */
  async release(
    tx: Prisma.TransactionClient,
    accountId: string,
  ): Promise<ReleasedSaleBooking[]> {
    const { BookingsFacade } =
      await import('../../bookings/bookings.facade.js');
    const bookings = this.moduleRef.get(BookingsFacade, { strict: false });
    return bookings.releaseAbonementBookings(tx, {
      accountId,
      reason: 'SALE_VOIDED',
    });
  }
}
