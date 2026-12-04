import { Injectable, Logger } from '@nestjs/common';
import {
  Prisma,
  SmsMessageKind,
  SmsProviderKind,
  StaffNotificationEvent,
} from '@prisma/client';
import { SmsServiceError } from '../../shared/sms/enums/sms-service-error.enum.js';
import { AccessService } from '../access/services/access.service.js';
import { STAFF_CHANGE_DELAY_MS } from './constants/staff-notification-queue.constants.js';
import { StaffBookingAction } from './enums/staff-booking-action.enum.js';
import { StaffNoticeBaseline } from './interfaces/staff-notice-baseline.interface.js';
import { StaffNoticeProduct } from './interfaces/staff-notice-product.interface.js';
import { StaffNoticeSnapshot } from './interfaces/staff-notice-snapshot.interface.js';
import { StaffNotificationAudience } from './interfaces/staff-notification-audience.interface.js';
import { StaffNotificationDraft } from './interfaces/staff-notification-draft.interface.js';
import {
  bookingPayload,
  shortClientName,
} from './rules/staff-notification-payload.rules.js';
import { staffNotificationRecipients } from './rules/staff-notification-recipients.rules.js';
import { StaffNoticeReader } from './services/staff-notice-reader.service.js';
import { StaffNotificationQueueService } from './services/staff-notification-queue.service.js';
import { StaffNotificationSettingsService } from './services/staff-notification-settings.service.js';
import { StaffNotificationService } from './services/staff-notification.service.js';

const CLIENT_ACTION_EVENTS: Record<StaffBookingAction, StaffNotificationEvent> =
  {
    [StaffBookingAction.CREATED]: StaffNotificationEvent.BOOKING_CREATED,
    [StaffBookingAction.REQUESTED]: StaffNotificationEvent.BOOKING_REQUESTED,
    [StaffBookingAction.RESCHEDULED]: StaffNotificationEvent.BOOKING_CHANGED,
    [StaffBookingAction.CANCELLED]: StaffNotificationEvent.BOOKING_CANCELLED,
    [StaffBookingAction.CONFIRMED]:
      StaffNotificationEvent.BOOKING_CONFIRMED_BY_CLIENT,
  };

/**
 * What `bookings`, `client-notifications` and `inventory` tell staff about. Never throws and never holds up
 * the action: a failure is logged.
 */
@Injectable()
export class StaffNotificationsFacade {
  private readonly logger = new Logger(StaffNotificationsFacade.name);

  constructor(
    private readonly rows: StaffNotificationService,
    private readonly settings: StaffNotificationSettingsService,
    private readonly reader: StaffNoticeReader,
    private readonly access: AccessService,
    private readonly queue: StaffNotificationQueueService,
  ) {}

  /** A client booked, moved, cancelled or confirmed a booking: delivered at once. */
  async clientBookingAction(
    bookingId: string,
    action: StaffBookingAction,
    details: { previousStartAt?: Date } = {},
  ): Promise<void> {
    await this.guard(`client ${action} bookingId=${bookingId}`, async () => {
      const booking = await this.reader.booking(bookingId);
      if (!booking || booking.deleted) return;
      await this.deliver(
        {
          locationId: booking.locationId,
          event: CLIENT_ACTION_EVENTS[action],
          byClient: true,
          bookingId,
          reviewId: null,
          payload: bookingPayload(booking, {
            previousStartAt:
              action === StaffBookingAction.RESCHEDULED
                ? (details.previousStartAt ?? null)
                : null,
          }),
        },
        {
          ownUserIds: staffUserIds(booking.items),
          toAll: true,
          actorUserId: null,
        },
      );
    });
  }

  /**
   * A colleague created (`before` null), changed or cancelled a booking; called after the change
   * is saved. Each master before and after gets one row that later changes fold into, delivered
   * 2 minutes after the last of them.
   */
  async staffBookingChange(
    bookingId: string,
    before: StaffNoticeSnapshot | null,
    actorUserId: string | null,
  ): Promise<void> {
    await this.guard(`staff change bookingId=${bookingId}`, async () => {
      const booking = await this.reader.booking(bookingId);
      if (!booking) return;
      const beforeUserIds = before
        ? await this.reader.staffUserIds(booking.locationId, before.staffIds)
        : [];
      const affected = [
        ...new Set([...beforeUserIds, ...staffUserIds(booking.items)]),
      ].filter((userId) => userId !== actorUserId);
      if (!affected.length) return;
      const readers = await this.access.bookingReaders(
        booking.locationId,
        affected,
      );
      const userIds = affected.filter((userId) => readers.has(userId));
      if (!userIds.length) return;
      const baseline: StaffNoticeBaseline | null = before && {
        status: before.status,
        startAt: before.startAt.toISOString(),
        endAt: before.endAt.toISOString(),
        staffUserIds: beforeUserIds,
        serviceIds: before.serviceIds,
      };
      const deliverAt = new Date(Date.now() + STAFF_CHANGE_DELAY_MS);
      await this.rows.transaction(async (tx) => {
        await this.rows.lockBooking(bookingId, tx);
        const waiting = await this.rows.findWaitingChanges(
          bookingId,
          userIds,
          tx,
        );
        await this.rows.postpone(
          waiting.map((row) => row.id),
          deliverAt,
          tx,
        );
        const waitingUsers = new Set(waiting.map((row) => row.userId));
        const created = await Promise.all(
          userIds
            .filter((userId) => !waitingUsers.has(userId))
            .map((userId) =>
              this.rows.createChange(
                userId,
                booking.locationId,
                bookingId,
                baseline,
                deliverAt,
                tx,
              ),
            ),
        );
        await this.queue.send(
          [...waiting, ...created].map((row) => ({
            notificationId: row.id,
            startAfter: deliverAt,
          })),
          tx,
        );
      });
    });
  }

  /** A new review of a visit; imported reviews and edits are not news. */
  async reviewCreated(reviewId: string): Promise<void> {
    await this.guard(`review reviewId=${reviewId}`, async () => {
      const review = await this.reader.review(reviewId);
      if (!review || review.imported) return;
      const booking = review.bookingId
        ? await this.reader.booking(review.bookingId)
        : null;
      const ownUserIds = review.staffIds.length
        ? await this.reader.staffUserIds(review.locationId, review.staffIds)
        : staffUserIds(booking?.items ?? []);
      await this.deliver(
        {
          locationId: review.locationId,
          event: StaffNotificationEvent.REVIEW_CREATED,
          byClient: true,
          bookingId: review.bookingId,
          reviewId: review.id,
          payload: bookingPayload(booking, {
            rating: review.rating,
            clientName: shortClientName(
              review.authorFirstName,
              review.authorLastName,
            ),
          }),
        },
        { ownUserIds, toAll: true, actorUserId: null },
      );
    });
  }

  /** An SMS to a client about a booking finally failed; test SMS are left out. */
  async smsFailed(smsMessageId: string): Promise<void> {
    await this.guard(`sms failed smsMessageId=${smsMessageId}`, async () => {
      const sms = await this.reader.sms(smsMessageId);
      if (!sms?.bookingId || sms.kind === SmsMessageKind.TEST) return;
      const booking = await this.reader.booking(sms.bookingId);
      if (!booking || booking.deleted) return;
      await this.deliver(
        {
          locationId: sms.locationId,
          event: StaffNotificationEvent.SMS_FAILED,
          byClient: false,
          bookingId: booking.id,
          reviewId: null,
          payload: bookingPayload(booking, { smsKind: sms.kind }),
        },
        { ownUserIds: [], toAll: true, actorUserId: null },
      );
    });
  }

  /**
   * The location's SMS service refuses every message: those who can fix the connection hear about
   * it at once. The caller makes sure it is once per breakdown.
   */
  async smsServiceFailed(
    locationId: string,
    provider: SmsProviderKind,
    error: SmsServiceError,
  ): Promise<void> {
    await this.guard(
      `sms service failed locationId=${locationId} error=${error}`,
      async () => {
        await this.deliver(
          {
            locationId,
            event: StaffNotificationEvent.SMS_SERVICE_FAILED,
            byClient: false,
            bookingId: null,
            reviewId: null,
            payload: bookingPayload(null, {
              smsProvider: provider,
              smsError: error,
            }),
          },
          { ownUserIds: [], toAll: false, actorUserId: null, byAccess: true },
        );
      },
    );
  }

  /**
   * Products of one stock operation fell to or below their minimum: everyone who sees the stock
   * hears about it at once, one notification per operation. The rows join `tx`, so a rolled back
   * operation tells nobody; who gets them is read outside it.
   */
  async lowStock(
    locationId: string,
    products: StaffNoticeProduct[],
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    if (!products.length) return;
    await this.guard(
      `low stock locationId=${locationId} products=${products.length}`,
      async () => {
        await this.deliver(
          {
            locationId,
            event: StaffNotificationEvent.LOW_STOCK,
            byClient: false,
            bookingId: null,
            reviewId: null,
            payload: bookingPayload(null, {
              products: [...products].sort((a, b) =>
                a.name.localeCompare(b.name, 'ru'),
              ),
            }),
          },
          { ownUserIds: [], toAll: false, actorUserId: null, byAccess: true },
          tx,
        );
      },
    );
  }

  private async deliver(
    draft: StaffNotificationDraft,
    audience: StaffNotificationAudience,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const readers = await this.access.bookingReaders(
      draft.locationId,
      audience.ownUserIds,
    );
    const settings = await this.settings.findMany(
      [...readers.keys()],
      draft.locationId,
    );
    const userIds = staffNotificationRecipients(
      draft.event,
      audience,
      readers,
      settings,
    );
    if (!userIds.length) return;
    const now = new Date();
    const save = async (db: Prisma.TransactionClient) => {
      const rows = await this.rows.createDrafts(draft, userIds, now, db);
      await this.queue.send(
        rows.map((row) => ({ notificationId: row.id, startAfter: now })),
        db,
      );
    };
    await (tx ? save(tx) : this.rows.transaction(save));
    this.logger.log(
      `staff notification: event=${draft.event} locationId=${draft.locationId} bookingId=${draft.bookingId ?? '-'} recipients=${userIds.length}`,
    );
  }

  private async guard(what: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.error(
        `Failed to notify staff: ${what}`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}

function staffUserIds(items: { staffUserId: string | null }[]): string[] {
  return [...new Set(items.flatMap((item) => item.staffUserId ?? []))];
}
