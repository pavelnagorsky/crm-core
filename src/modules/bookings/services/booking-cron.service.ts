import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { CLICK_ID_RETENTION_DAYS } from '../../../shared/traffic/constants/traffic-limits.constants.js';
import { BookingStatus, ClientNoticeType, Prisma } from '@prisma/client';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { DatabaseService } from '../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/active-business.where.js';
import { LocationService } from '../../location/services/location.service.js';
import { BookingNotificationData } from '../../notifications/interfaces/booking-notification-data.interface.js';
import { HasEmailChannel } from '../../notifications/interfaces/has-email-channel.interface.js';
import { AbstractNotification } from '../../notifications/messages/abstract.notification.js';
import { ReviewRequestNotification } from '../../notifications/messages/review-request.notification.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { BookingsFacade } from '../bookings.facade.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import {
  clientNoticeToSend,
  NO_CLIENT_NOTICE,
} from '../rules/booking-client-notice.rules.js';
import { toSmsBooking } from '../utils/sms-booking.js';
import { reviewRequestWindow } from '../rules/booking-cron.rules.js';
import { BookingClientTokenService } from '../../../shared/booking-client-token/booking-client-token.service.js';
import { BookingEventsService } from './booking-events.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The SMS of each staff change notice. */
const STAFF_NOTICE_SMS = {
  [ClientNoticeType.CREATED]: 'STAFF_CREATED',
  [ClientNoticeType.RESCHEDULED]: 'STAFF_RESCHEDULED',
  [ClientNoticeType.CANCELLED]: 'STAFF_CANCELLED',
} as const satisfies Record<ClientNoticeType, string>;

@Injectable()
export class BookingCronService {
  private readonly logger = new Logger(BookingCronService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly bookings: BookingsFacade,
    private readonly notifications: NotificationsService,
    private readonly locationService: LocationService,
    private readonly reviews: ReviewsFacade,
    private readonly clientTokens: BookingClientTokenService,
    private readonly events: BookingEventsService,
    private readonly clientNotifications: ClientNotificationsFacade,
  ) {}

  /**
   * Asks clients of recently completed visits for a review, once per booking: an email when the
   * booking has one, an SMS by the location's notification settings when it has a phone.
   */
  @ExclusiveCron(CronExpression.EVERY_HOUR)
  async sendReviewRequests(): Promise<void> {
    const now = new Date();
    const { from, to } = reviewRequestWindow(now);
    const reviewableLocation = {
      ...ACTIVE_LOCATION_WHERE,
      reviewsEnabled: true,
    } satisfies Prisma.LocationWhereInput;

    const candidates = await this.db.booking.findMany({
      where: {
        status: BookingStatus.COMPLETED,
        endAt: { gt: from, lte: to },
        OR: [{ clientEmail: { not: null } }, { clientPhone: { not: null } }],
        reviewRequestSentAt: null,
        deletedAt: null,
        location: reviewableLocation,
      },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!candidates.length) return;

    const reviewed = await this.reviews.findReviewedBookingIds(
      candidates.map((booking) => booking.id),
    );
    const bookings = candidates.filter((booking) => !reviewed.has(booking.id));
    if (!bookings.length) return;

    this.logger.log(
      `Sending review requests for ${bookings.length} booking(s)`,
    );

    const locales = await this.locationService.getLocalesByIds([
      ...new Set(bookings.map((booking) => booking.locationId)),
    ]);

    await Promise.all(
      bookings.map(async (booking) => {
        const locale = locales.get(booking.locationId);
        if (!locale) return;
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
          () =>
            booking.clientEmail
              ? new ReviewRequestNotification(
                  this.notificationData(booking, locale.timezone),
                  this.clientTokens.managementUrl(
                    this.clientTokens.generateClientToken(booking.id),
                  ),
                )
              : null,
          (tx) =>
            this.clientNotifications.queueReviewRequest(
              tx,
              toSmsBooking(booking),
            ),
        );
      }),
    );
  }

  /**
   * Sends the notices queued by staff creating, moving or cancelling a booking once the undo
   * window passes. What to say follows the booking now; each channel follows its settings then.
   */
  @ExclusiveCron(CronExpression.EVERY_MINUTE)
  async sendClientNotices(): Promise<void> {
    const now = new Date();
    const bookings = await this.db.booking.findMany({
      where: {
        clientNoticeAt: { lte: now },
        deletedAt: null,
        location: ACTIVE_LOCATION_WHERE,
      },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!bookings.length) return;

    this.logger.log(`Sending ${bookings.length} queued client notice(s)`);

    const settings = new Map(
      await Promise.all(
        [...new Set(bookings.map((booking) => booking.locationId))].map(
          async (locationId) =>
            [
              locationId,
              await Promise.all([
                this.locationService.getBookingSettings(locationId),
                this.clientNotifications.emailSettings(locationId),
              ]).catch(() => null),
            ] as const,
        ),
      ),
    );

    await Promise.all(
      bookings.map(async (booking) => {
        const location = settings.get(booking.locationId);
        if (!location) return;
        const [locale, email] = location;
        const kind = clientNoticeToSend(booking, now);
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
          () => {
            switch (kind) {
              case ClientNoticeType.CREATED:
                return email.staffCreated
                  ? this.events.createdNotification(booking, locale.timezone)
                  : null;
              case ClientNoticeType.RESCHEDULED:
                return email.staffRescheduled
                  ? this.events.statusNotification(
                      booking,
                      'RESCHEDULED',
                      {
                        previousStartAt: booking.clientNoticeFromStartAt,
                        previousServicesTotal: booking.clientNoticeFromTotal,
                      },
                      locale,
                    )
                  : null;
              case ClientNoticeType.CANCELLED:
                return email.staffCancelled
                  ? this.events.statusNotification(
                      booking,
                      'CANCELLED',
                      { cancellationReason: booking.cancellationReason },
                      locale,
                    )
                  : null;
              default:
                return null;
            }
          },
          kind
            ? (tx) =>
                this.clientNotifications.queueStaffNotice(
                  tx,
                  toSmsBooking(booking),
                  STAFF_NOTICE_SMS[kind],
                )
            : undefined,
        );
      }),
    );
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
   * Marks the booking as notified only if it is unchanged, so each message goes out once. The
   * email and the SMS are queued in the same transaction: a booking is never marked without them.
   */
  private async claim(
    booking: Pick<BookingWithItems, 'id' | 'locationId'>,
    update: Prisma.BookingUpdateManyArgs,
    notification: () => (AbstractNotification & HasEmailChannel) | null,
    sms?: (tx: Prisma.TransactionClient) => Promise<void>,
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
        const email = notification();
        if (email) await this.notifications.enqueue(email, tx);
        await sms?.(tx);
      });
    } catch (error) {
      // Rolled back: the booking stays unmarked and the next run picks it up.
      this.logger.error(
        `Failed to mark and queue a client email: bookingId=${booking.id} locationId=${booking.locationId}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private notificationData(
    booking: BookingWithItems,
    timezone: string,
  ): BookingNotificationData {
    return {
      id: booking.id,
      locationId: booking.locationId,
      clientFirstName: booking.clientFirstName,
      clientLastName: booking.clientLastName,
      clientEmail: booking.clientEmail!,
      serviceTitle: booking.items.map((item) => item.serviceTitle).join(', '),
      staffName: [...new Set(booking.items.map((item) => item.staffName))].join(
        ', ',
      ),
      startAt: booking.startAt,
      endAt: booking.endAt,
      timezone,
    };
  }
}
