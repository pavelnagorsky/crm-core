import { Injectable } from '@nestjs/common';
import { BookingChannel } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';

/** Small reads of bookings for the admin panel. */
@Injectable()
export class BookingDirectoryService {
  constructor(private readonly db: DatabaseService) {}

  /** When the last booking made by a client came in, on the whole platform. */
  async lastOnlineBookingAt(): Promise<Date | null> {
    const booking = await this.db.booking.findFirst({
      where: { channel: { not: BookingChannel.MANUAL } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return booking?.createdAt ?? null;
  }
}
