import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { TrafficSource } from '../../../../shared/traffic/enums/traffic-source.enum.js';
import { FirstClientBooking } from '../../interfaces/first-client-booking.interface.js';

/**
 * Read-only booking facts the client acquisition projection is built from
 * (docs/refactoring-plan.md, D9). Deleted bookings included where it says so.
 */
@Injectable()
export class ClientAcquisitionReadService {
  constructor(private readonly db: DatabaseService) {}

  /** The client of a booking, deleted or not; null for an anonymous or unknown booking. */
  async clientOf(
    bookingId: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<string | null> {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      select: { clientId: true },
    });
    return booking?.clientId ?? null;
  }

  /** The client's earliest booking that is not deleted (by creation, then id); null without one. */
  async firstBooking(
    clientId: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<FirstClientBooking | null> {
    const first = await tx.booking.findFirst({
      where: { clientId, deletedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        createdAt: true,
        trafficSource: true,
        trafficSourceDetail: true,
      },
    });
    return first
      ? {
          ...first,
          trafficSource: first.trafficSource as TrafficSource | null,
        }
      : null;
  }
}
