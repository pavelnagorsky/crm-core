import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { subDays, subMinutes } from 'date-fns';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { guestVisitSelect } from '../../constants/guest-visit.select.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { BotVisitCounts } from '../../interfaces/bot-visit-counts.interface.js';
import { GuestVisit } from '../../interfaces/guest-visit.type.js';
import { ClientVisitsOf } from '../../interfaces/client-visits-of.interface.js';

const UPCOMING = [BookingStatus.PENDING, BookingStatus.CONFIRMED];
/** The job that completes visits runs every 10 minutes: until then a visit that is over still shows. */
const ENDED_SHOWN_MINUTES = 15;

/** Visits of one client of a brand, for the client themselves: whose they are is checked in every query. */
@Injectable()
export class ClientVisitsReadService {
  constructor(private readonly db: DatabaseService) {}

  /** Not started yet, the nearest first. */
  upcoming(
    of: ClientVisitsOf,
    take: number,
    now = new Date(),
  ): Promise<BookingWithItems[]> {
    return this.db.booking.findMany({
      where: {
        ...ownWhere(of),
        status: { in: UPCOMING },
        startAt: { gt: now },
      },
      include: bookingWithItemsInclude,
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      take,
    });
  }

  /**
   * Upcoming and running visits for «Мои записи», the nearest first: a guest who is late looks for the address after the
   * visit has started.
   */
  current(
    of: ClientVisitsOf,
    take: number,
    now = new Date(),
  ): Promise<GuestVisit[]> {
    return this.db.booking.findMany({
      where: {
        ...ownWhere(of),
        status: { in: UPCOMING },
        endAt: { gt: subMinutes(now, ENDED_SHOWN_MINUTES) },
      },
      select: guestVisitSelect,
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      take,
    });
  }

  /** The visits they came to since `since`, the latest first. */
  completedSince(
    of: ClientVisitsOf,
    since: Date,
    take: number,
  ): Promise<GuestVisit[]> {
    return this.db.booking.findMany({
      where: {
        ...ownWhere(of),
        status: BookingStatus.COMPLETED,
        startAt: { gte: since },
      },
      select: guestVisitSelect,
      orderBy: [{ startAt: 'desc' }, { id: 'desc' }],
      take,
    });
  }

  /** One of them in any status; null: unknown, deleted or not theirs. */
  find(of: ClientVisitsOf, id: string): Promise<BookingWithItems | null> {
    return this.db.booking.findFirst({
      where: { AND: [ownWhere(of), { id }] },
      include: bookingWithItemsInclude,
    });
  }

  /** The last visit they came to. */
  lastCompleted(
    of: ClientVisitsOf,
    locationId: string,
  ): Promise<BookingWithItems | null> {
    return this.db.booking.findFirst({
      where: {
        ...ownWhere(of),
        locationId,
        status: BookingStatus.COMPLETED,
      },
      include: bookingWithItemsInclude,
      orderBy: { startAt: 'desc' },
    });
  }

  /** What a person has booked through the bots of the brand, whatever chat it was in. */
  async botVisits(
    tx: Prisma.TransactionClient,
    { brandId, clientId, phone }: ClientVisitsOf & { phone: string },
    now = new Date(),
  ): Promise<BotVisitCounts> {
    const where: Prisma.BookingWhereInput = {
      location: { brandId },
      deletedAt: null,
      clientBotId: { not: null },
      OR: [{ clientPhone: phone }, ...(clientId ? [{ clientId }] : [])],
    };
    const upcoming = {
      ...where,
      status: { in: UPCOMING },
      startAt: { gt: now },
    };
    return {
      lastDay: await tx.booking.count({
        where: { ...where, createdAt: { gt: subDays(now, 1) } },
      }),
      upcoming: await tx.booking.count({
        where: { ...upcoming, groupSessionId: null },
      }),
      upcomingSessions: await tx.booking.count({
        where: { ...upcoming, groupSessionId: { not: null } },
      }),
    };
  }
}

function ownWhere({
  brandId,
  clientId,
  bookingIds = [],
}: ClientVisitsOf): Prisma.BookingWhereInput {
  return {
    deletedAt: null,
    location: { brandId, ...ACTIVE_LOCATION_WHERE },
    OR: [
      ...(clientId ? [{ clientId }] : []),
      ...(bookingIds.length ? [{ id: { in: bookingIds } }] : []),
    ],
  };
}
