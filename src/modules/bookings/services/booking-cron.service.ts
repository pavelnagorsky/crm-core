import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { CLICK_ID_RETENTION_DAYS } from '../../booking-traffic/constants/traffic-limits.constants.js';
import { Booking, BookingStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AUTOMATIC_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { LocationService } from '../../location/services/location.service.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { BookingLifecycleService } from './write/booking-lifecycle.service.js';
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
    private readonly lifecycle: BookingLifecycleService,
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
      ...AUTOMATIC_LOCATION_WHERE,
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
    const count = await this.lifecycle.completeElapsed();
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
    publish: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<void> {
    try {
      await this.db.$transaction(async (tx) => {
        // A location closed since the select is skipped, not an error.
        if (
          !(await this.locationService.acquireActiveOperationLock(
            booking.locationId,
            tx,
          ))
        )
          return;
        const { count } = await tx.booking.updateMany(update);
        if (count !== 1) return;
        await publish(tx);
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
