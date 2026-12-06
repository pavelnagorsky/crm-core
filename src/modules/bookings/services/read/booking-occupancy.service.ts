import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { BookedIntervalQuery } from '../../interfaces/booked-interval-query.interface.js';
import { BookedInterval } from '../../interfaces/booked-interval.interface.js';
import { OCCUPYING_BOOKING_STATUSES } from '../../rules/booking-occupancy.rules.js';

/**
 * Time the visits take, for the calendar's availability: active booking items of the staff
 * that overlap a range. Read-only; it lives in its own module so that calendar can read it
 * while bookings imports calendar.
 */
@Injectable()
export class BookingOccupancyService {
  constructor(private readonly db: DatabaseService) {}

  /** Pass `tx` for the re-check under the staff-day slot locks: it must see fresh rows. */
  async listBooked(
    query: BookedIntervalQuery,
    tx?: Prisma.TransactionClient,
  ): Promise<BookedInterval[]> {
    if (query.staffIds.length === 0) return [];
    return (tx ?? this.db).bookingItem.findMany({
      where: {
        locationId: query.locationId,
        staffId: { in: [...query.staffIds] },
        // (staffId, endAt) index: only items that end after the range starts are scanned.
        endAt: { gt: query.startAt },
        startAt: { lt: query.endAt },
        ...(query.excludeItemIds?.length
          ? { id: { notIn: [...query.excludeItemIds] } }
          : {}),
        booking: {
          deletedAt: null,
          status: { in: [...OCCUPYING_BOOKING_STATUSES] },
        },
      },
      select: { id: true, staffId: true, startAt: true, endAt: true },
    });
  }
}
