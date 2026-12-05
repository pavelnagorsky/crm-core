import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { CLICK_ID_RETENTION_DAYS } from '../../../shared/traffic/constants/traffic-limits.constants.js';
import { Booking, BookingStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/active-business.where.js';
import { LocationService } from '../../location/services/location.service.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { BookingsFacade } from '../bookings.facade.js';
import {
  clientNoticeToSend,
  NO_CLIENT_NOTICE,
} from '../rules/booking-client-notice.rules.js';
import {
  CRON_BATCH_SIZE,
  reviewRequestWindow,
} from '../rules/booking-cron.rules.js';
import { BookingEventsService } from './booking-events.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class BookingCronService {
  private readonly logger = new Logger(BookingCronService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly bookings: BookingsFacade,
    private readonly locationService: LocationService,
    private readonly reviews: ReviewsFacade,
    private readonly events: BookingEventsService,
  ) {}

  /**
   * Recently completed visits are due for a review request, once per booking: the claim and
   * `BookingReviewRequestDue` go in one transaction; client notifications send the email and SMS.
   * Pages of `CRON_BATCH_SIZE` by end time, one claim after another.
   */
  @ExclusiveCron(CronExpression.EVERY_HOUR)
  async sendReviewRequests(): Promise<void> {
    const now = new Date();
    const { from, to } = reviewRequestWindow(now);
    const reviewableLocation = {
      ...ACTIVE_LOCATION_WHERE,
      reviewsEnabled: true,
    } satisfies Prisma.LocationWhereInput;

    let after: Booking | null = null;
    for (;;) {
      const candidates: Booking[] = await this.db.booking.findMany({
        where: {
          status: BookingStatus.COMPLETED,
          endAt: { gt: from, lte: to },
          OR: [{ clientEmail: { not: null } }, { clientPhone: { not: null } }],
          reviewRequestSentAt: null,
          deletedAt: null,
          location: reviewableLocation,
          ...(after && {
            AND: [
              {
                OR: [
                  { endAt: { gt: after.endAt } },
                  { endAt: after.endAt, id: { gt: after.id } },
                ],
              },
            ],
          }),
        },
        orderBy: [{ endAt: 'asc' }, { id: 'asc' }],
        take: CRON_BATCH_SIZE,
      });
      if (!candidates.length) return;

      const reviewed = await this.reviews.findReviewedBookingIds(
        candidates.map((booking) => booking.id),
      );
      const bookings = candidates.filter(
        (booking) => !reviewed.has(booking.id),
      );
      if (bookings.length)
        this.logger.log(
          `Sending review requests for ${bookings.length} booking(s)`,
        );
      for (const booking of bookings)
        await this.claim(
          booking,
          {
            where: {
              id: booking.id,
              deletedAt: null,
              reviewRequestSentAt: null,
              updatedAt: booking.updatedAt,
              status: BookingStatus.COMPLETED,
              location: reviewableLocation,
            },
            data: { reviewRequestSentAt: now },
          },
          (tx) => this.events.reviewRequestDue(tx, booking),
        );
      if (candidates.length < CRON_BATCH_SIZE) return;
      after = candidates[candidates.length - 1];
    }
  }

  /**
   * The notices queued by staff creating, moving or cancelling a booking, once the undo window
   * passes: the claim and `BookingClientNoticeDue` go in one transaction. What to say follows
   * the booking now; a notice that no longer applies is only cleared. Pages of
   * `CRON_BATCH_SIZE` by due time, one claim after another.
   */
  @ExclusiveCron(CronExpression.EVERY_MINUTE)
  async sendClientNotices(): Promise<void> {
    const now = new Date();
    let after: Booking | null = null;
    for (;;) {
      const bookings: Booking[] = await this.db.booking.findMany({
        where: {
          clientNoticeAt: { lte: now },
          deletedAt: null,
          location: ACTIVE_LOCATION_WHERE,
          ...(after?.clientNoticeAt && {
            OR: [
              { clientNoticeAt: { gt: after.clientNoticeAt } },
              { clientNoticeAt: after.clientNoticeAt, id: { gt: after.id } },
            ],
          }),
        },
        orderBy: [{ clientNoticeAt: 'asc' }, { id: 'asc' }],
        take: CRON_BATCH_SIZE,
      });
      if (!bookings.length) return;

      this.logger.log(`Sending ${bookings.length} queued client notice(s)`);

      for (const booking of bookings) {
        const notice = clientNoticeToSend(booking, now);
        await this.claim(
          booking,
          {
            // Restoring the version below would undo an edit made since the select; retry next minute.
            where: {
              id: booking.id,
              deletedAt: null,
              clientNoticeAt: booking.clientNoticeAt,
              updatedAt: booking.updatedAt,
              location: ACTIVE_LOCATION_WHERE,
            },
            // Bookkeeping, not an edit: keeps the version staff hold in an open form valid.
            data: { ...NO_CLIENT_NOTICE, updatedAt: booking.updatedAt },
          },
          notice
            ? (tx) => this.events.clientNoticeDue(tx, booking, notice)
            : undefined,
        );
      }
      if (bookings.length < CRON_BATCH_SIZE) return;
      after = bookings[bookings.length - 1];
    }
  }

  /**
   * Daily: erases ad click ids older than the retention period. They identify a visitor at the
   * ad platform; the click id type stays as evidence of the source.
   */
  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async purgeClickIds(now = new Date()): Promise<number> {
    const { count } = await this.db.bookingTrafficTouch.updateMany({
      where: {
        clickId: { not: null },
        createdAt: {
          lt: new Date(now.getTime() - CLICK_ID_RETENTION_DAYS * DAY_MS),
        },
      },
      data: { clickId: null },
    });
    if (count > 0) this.logger.log(`Erased ${count} booking click id(s)`);
    return count;
  }

  @ExclusiveCron(CronExpression.EVERY_10_MINUTES)
  async completeElapsed(): Promise<void> {
    const count = await this.bookings.completeElapsed();
    if (count > 0)
      this.logger.log(`Auto-completed ${count} elapsed booking(s)`);
  }

  /**
   * Marks the booking only if it is unchanged, so each notice is published once: the mark and
   * the event go in the same transaction.
   */
  private async claim(
    booking: Pick<Booking, 'id' | 'locationId'>,
    update: Prisma.BookingUpdateManyArgs,
    publish?: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<void> {
    try {
      await this.db.$transaction(async (tx) => {
        if (
          !(await this.locationService.acquireActiveOperationLock(
            booking.locationId,
            tx,
          ))
        )
          return;
        const { count } = await tx.booking.updateMany(update);
        if (count !== 1) return;
        await publish?.(tx);
      });
    } catch (error) {
      // Rolled back: the booking stays unmarked and the next run picks it up.
      this.logger.error(
        `Failed to mark a booking notice: bookingId=${booking.id} locationId=${booking.locationId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
