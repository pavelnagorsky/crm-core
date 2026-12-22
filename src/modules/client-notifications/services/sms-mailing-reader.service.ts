import { Injectable } from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';

/**
 * Read-only check of a mailing SMS before it goes out (docs/mailings-api.md, section 0.2): the
 * client is there, has not opted out and is not banned; a scenario message also waits for a
 * client without a future booking. Clients and bookings import this module (through bookings),
 * so their services cannot be injected here without a cycle; this reads the few columns the
 * check needs and never writes them, as SmsBookingReader.
 */
@Injectable()
export class SmsMailingReader {
  constructor(private readonly db: DatabaseService) {}

  /** The client still takes mailings: exists, no opt-out, no ban. */
  async clientTakesMailings(clientId: string): Promise<boolean> {
    const client = await this.db.client.findUnique({
      where: { id: clientId },
      select: { mailingsOptOutAt: true, bannedAt: true },
    });
    return !!client && !client.mailingsOptOutAt && !client.bannedAt;
  }

  /** A pending or confirmed booking of the client that has not started, in an active location. */
  async hasFutureBooking(clientId: string, now: Date): Promise<boolean> {
    const booking = await this.db.booking.findFirst({
      where: {
        clientId,
        deletedAt: null,
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        startAt: { gt: now },
        location: ACTIVE_LOCATION_WHERE,
      },
      select: { id: true },
    });
    return booking !== null;
  }
}
