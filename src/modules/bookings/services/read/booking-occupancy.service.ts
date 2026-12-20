import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { BookedIntervalQuery } from '../../interfaces/booked-interval-query.interface.js';
import { BookedInterval } from '../../interfaces/booked-interval.interface.js';
import { BookingLoadInterval } from '../../interfaces/booking-load-interval.interface.js';
import { SessionBookings } from '../../interfaces/session-bookings.interface.js';
import { UpcomingBookingLine } from '../../interfaces/upcoming-booking-line.interface.js';
import { ACTIVE_BOOKING_STATUSES } from '../../rules/booking-cron.rules.js';
import {
  LOAD_BOOKING_STATUSES,
  OCCUPYING_BOOKING_STATUSES,
} from '../../rules/booking-occupancy.rules.js';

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
          // A participant holds no time: the session does (GroupSessionOccupancyService).
          groupSessionId: null,
          status: { in: [...OCCUPYING_BOOKING_STATUSES] },
        },
      },
      select: {
        id: true,
        staffId: true,
        startAt: true,
        endAt: true,
        serviceTitle: true,
      },
    });
  }

  /**
   * Seats the bookings of group sessions take; a session without bookings is absent. Pass `tx`
   * under the lock of the sessions (GroupSessionsFacade.lockForSeats).
   */
  async sessionSeats(
    sessionIds: readonly string[],
    tx?: Prisma.TransactionClient,
  ): Promise<Map<string, SessionBookings>> {
    if (sessionIds.length === 0) return new Map();
    const rows = await (tx ?? this.db).booking.findMany({
      where: this.sessionBookingsWhere(sessionIds),
      select: {
        groupSessionId: true,
        partySize: true,
        items: {
          where: { abonementAccountId: { not: null } },
          select: { id: true },
        },
      },
    });
    const result = new Map<string, SessionBookings>();
    for (const { groupSessionId, partySize, items } of rows) {
      const taken = result.get(groupSessionId!) ?? {
        bookings: 0,
        seats: 0,
        abonementBookings: 0,
      };
      taken.bookings += 1;
      taken.seats += partySize;
      if (items.length > 0) taken.abonementBookings += 1;
      result.set(groupSessionId!, taken);
    }
    return result;
  }

  /** Clients with an active booking in any of these sessions. */
  async sessionClientIds(
    sessionIds: readonly string[],
    tx: Prisma.TransactionClient,
  ): Promise<string[]> {
    if (sessionIds.length === 0) return [];
    const rows = await tx.booking.findMany({
      where: {
        ...this.sessionBookingsWhere(sessionIds),
        clientId: { not: null },
      },
      distinct: ['clientId'],
      select: { clientId: true },
    });
    return rows.map((row) => row.clientId!);
  }

  /** The client has an active booking in the session; under the lock of the session. */
  async hasSessionClient(
    tx: Prisma.TransactionClient,
    sessionId: string,
    clientId: string,
    exceptBookingId?: string,
  ): Promise<boolean> {
    const found = await tx.booking.findFirst({
      where: {
        ...this.sessionBookingsWhere([sessionId]),
        clientId,
        ...(exceptBookingId && { id: { not: exceptBookingId } }),
      },
      select: { id: true },
    });
    return found !== null;
  }

  private sessionBookingsWhere(
    sessionIds: readonly string[],
  ): Prisma.BookingWhereInput {
    return {
      groupSessionId: { in: [...sessionIds] },
      deletedAt: null,
      status: { in: [...OCCUPYING_BOOKING_STATUSES] },
    };
  }

  /** Service items that count toward business capacity and service revenue. */
  async listLoad(
    locationId: string,
    staffIds: readonly string[] | undefined,
    startAt: Date,
    endAt: Date,
  ): Promise<BookingLoadInterval[]> {
    if (staffIds?.length === 0) return [];
    const rows = await this.db.bookingItem.findMany({
      where: {
        locationId,
        ...(staffIds ? { staffId: { in: [...staffIds] } } : {}),
        endAt: { gt: startAt },
        startAt: { lt: endAt },
        booking: {
          deletedAt: null,
          status: { in: [...LOAD_BOOKING_STATUSES] },
        },
      },
      select: {
        id: true,
        bookingId: true,
        staffId: true,
        startAt: true,
        endAt: true,
        customPrice: true,
        chargedPrice: true,
        booking: { select: { groupSessionId: true } },
      },
    });
    return rows.map((item) => ({
      id: item.id,
      bookingId: item.bookingId,
      staffId: item.staffId,
      startAt: item.startAt,
      endAt: item.endAt,
      serviceAmount: item.customPrice ?? item.chargedPrice,
      groupSessionId: item.booking.groupSessionId,
    }));
  }

  /** Lines of pending and confirmed visits starting in [from, to), by start: what new location hours may leave out. */
  async listUpcomingLines(
    locationId: string,
    from: Date,
    to: Date,
  ): Promise<UpcomingBookingLine[]> {
    const rows = await this.db.bookingItem.findMany({
      where: {
        locationId,
        startAt: { gte: from, lt: to },
        booking: {
          deletedAt: null,
          // Sessions are listed as sessions, not as a visit per participant.
          groupSessionId: null,
          status: { in: [...ACTIVE_BOOKING_STATUSES] },
        },
      },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      select: {
        bookingId: true,
        staffId: true,
        staffName: true,
        startAt: true,
        endAt: true,
        serviceDuration: true,
        booking: { select: { clientFirstName: true, clientLastName: true } },
      },
    });
    return rows.map(({ booking, ...line }) => ({ ...line, ...booking }));
  }
}
