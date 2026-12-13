import { Injectable } from '@nestjs/common';
import { BookingStatus, MailingSendStatus, Prisma, SmsMessageStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ClientVisitReadService } from '../../bookings/aggregates/services/client-visit-read.service.js';
import { ClientBookingTouch } from '../../bookings/interfaces/client-booking-touch.interface.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { MAILING_ATTRIBUTION_DAYS } from '../constants/mailing.constants.js';
import { MailingStats } from '../interfaces/mailing-stats.interface.js';
import { attributeBookings } from '../rules/mailing-attribution.rules.js';

const DAY_MS = 86_400_000;
const UPCOMING: readonly BookingStatus[] = [BookingStatus.PENDING, BookingStatus.CONFIRMED];

/** A message that went out: a queued send whose SMS is still there. */
const SENT_WHERE = {
  status: MailingSendStatus.QUEUED,
  smsMessageId: { not: null },
} satisfies Prisma.MailingSendWhereInput;

/**
 * The report of a scenario or a one-off mailing (docs/mailings-api.md, section 3.1): sent,
 * delivered, skipped, and the bookings attributed to its messages by last touch with their
 * revenue.
 */
@Injectable()
export class MailingStatsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly visits: ClientVisitReadService,
    private readonly notifications: ClientNotificationsFacade,
  ) {}

  /** The report of the sends of the brand matching `where`. */
  async stats(
    brandId: string,
    where: Prisma.MailingSendWhereInput,
    now: Date,
  ): Promise<MailingStats> {
    const [sent, skipped] = await Promise.all([
      this.db.mailingSend.findMany({
        where: { ...where, brandId, ...SENT_WHERE },
        select: { id: true, clientId: true, sendAt: true, smsMessageId: true },
      }),
      this.db.mailingSend.count({
        where: { ...where, brandId, status: MailingSendStatus.SKIPPED },
      }),
    ]);
    const empty = {
      sent: 0,
      delivered: 0,
      booked: 0,
      upcoming: 0,
      revenue: new Prisma.Decimal(0),
      skipped,
    };
    if (!sent.length) return empty;

    const [statuses, attributed] = await Promise.all([
      this.notifications.smsStatuses(sent.map((send) => send.smsMessageId!)),
      this.attributed(brandId, sent),
    ]);
    const own = new Set(sent.map((send) => send.id));
    const bookings = attributed.filter((item) => own.has(item.sendId)).map((item) => item.booking);
    return {
      sent: sent.length,
      delivered: [...statuses.values()].filter((item) => item.status === SmsMessageStatus.DELIVERED)
        .length,
      booked: bookings.length,
      upcoming: bookings.filter(
        (booking) => UPCOMING.includes(booking.status) && booking.startAt > now,
      ).length,
      revenue: bookings.reduce(
        (sum, booking) => (booking.revenue ? sum.plus(booking.revenue) : sum),
        new Prisma.Decimal(0),
      ),
      skipped,
    };
  }

  /**
   * The bookings attributed to these sends by last touch: every later message of the same clients
   * competes for them, whatever its scenario or mailing.
   */
  async attributed(
    brandId: string,
    sends: readonly { id: string; clientId: string; sendAt: Date }[],
  ): Promise<{ sendId: string; booking: ClientBookingTouch }[]> {
    if (!sends.length) return [];
    const clientIds = [...new Set(sends.map((send) => send.clientId))];
    const first = new Date(Math.min(...sends.map((send) => send.sendAt.getTime())));
    const last = Math.max(...sends.map((send) => send.sendAt.getTime()));
    const [competing, bookings] = await Promise.all([
      this.db.mailingSend.findMany({
        where: { brandId, clientId: { in: clientIds }, sendAt: { gte: first }, ...SENT_WHERE },
        select: { id: true, clientId: true, sendAt: true },
      }),
      this.visits.bookingsCreated(
        clientIds,
        first,
        new Date(last + MAILING_ATTRIBUTION_DAYS * DAY_MS),
      ),
    ]);
    const bySend = attributeBookings(competing, bookings);
    return bookings
      .filter((booking) => bySend.has(booking.id))
      .map((booking) => ({ sendId: bySend.get(booking.id)!, booking }));
  }
}
