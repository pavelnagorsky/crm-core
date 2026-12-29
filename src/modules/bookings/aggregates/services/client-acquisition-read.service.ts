import { Injectable } from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { TrafficSource } from '../../../booking-traffic/enums/traffic-source.enum.js';
import { FirstClientBooking } from '../../interfaces/first-client-booking.interface.js';

/**
 * Read-only booking facts the client acquisition projection (docs/refactoring-plan.md, D9) and
 * the first-visit rewards (docs/loyalty-stage2-api.md, section 7) are built from. Deleted bookings
 * included where it says so.
 */
@Injectable()
export class ClientAcquisitionReadService {
  constructor(private readonly db: DatabaseService) {}

  /** The client of a booking, deleted or not; null for an anonymous or unknown booking. */
  async clientOf(bookingId: string): Promise<string | null> {
    const booking = await this.db.booking.findUnique({
      where: { id: bookingId },
      select: { clientId: true },
    });
    return booking?.clientId ?? null;
  }

  /** The client's earliest booking that is not deleted (by creation, then id); null without one. */
  async firstBooking(clientId: string): Promise<FirstClientBooking | null> {
    const first = await this.db.booking.findFirst({
      where: { clientId, deletedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        createdAt: true,
        trafficSource: true,
        trafficSourceDetail: true,
        referredById: true,
      },
    });
    return first
      ? {
          ...first,
          trafficSource: first.trafficSource as TrafficSource | null,
        }
      : null;
  }

  /** The client has a completed visit that is not deleted. */
  async hasCompletedVisit(clientId: string): Promise<boolean> {
    const visit = await this.db.booking.findFirst({
      where: { clientId, status: BookingStatus.COMPLETED, deletedAt: null },
      select: { id: true },
    });
    return visit !== null;
  }

  /**
   * The visit is the client's first completed one: completed, not deleted, and no other completed
   * visit of the client starts before it (by start, then id). Exactly one visit of a client is the
   * first, whatever order the visits were completed in.
   */
  async isFirstCompletedVisit(
    clientId: string,
    bookingId: string,
  ): Promise<boolean> {
    return (await this.firstCompletedVisitId(clientId)) === bookingId;
  }

  /** The client's first completed visit that is not deleted (by start, then id); null - none. */
  async firstCompletedVisitId(clientId: string): Promise<string | null> {
    const first = await this.db.booking.findFirst({
      where: { clientId, status: BookingStatus.COMPLETED, deletedAt: null },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    return first?.id ?? null;
  }
}
