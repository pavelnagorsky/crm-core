import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StaffNotification, StaffNotificationEvent } from '@prisma/client';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { BookingReadAccess } from '../../access/interfaces/booking-read-access.interface.js';
import { AccessService } from '../../access/services/access.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { StaffBookingNotification } from '../../notifications/messages/staff-booking.notification.js';
import { StaffLowStockNotification } from '../../notifications/messages/staff-low-stock.notification.js';
import { StaffSmsServiceNotification } from '../../notifications/messages/staff-sms-service.notification.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { UserService } from '../../user/services/user.service.js';
import { STAFF_LOW_STOCK_EMAIL_PRODUCTS } from '../constants/staff-notification-feed.constants.js';
import { STAFF_SMS_KIND_LABELS } from '../constants/staff-sms-kind-labels.constants.js';
import { STAFF_SMS_PROVIDER_NAMES } from '../constants/staff-sms-provider-names.constants.js';
import { StaffNoticeBaseline } from '../interfaces/staff-notice-baseline.interface.js';
import { StaffNotificationPayload } from '../interfaces/staff-notification-payload.interface.js';
import {
  baselineState,
  bookingState,
  coalescedOutcome,
} from '../rules/staff-notice-coalesce.rules.js';
import { staffEmailVariant } from '../rules/staff-notification-email.rules.js';
import { bookingPayload } from '../rules/staff-notification-payload.rules.js';
import { mayReceive } from '../rules/staff-notification-recipients.rules.js';
import {
  staffNotificationPreferences,
  wantsEmail,
  wantsEvent,
  wantsInApp,
} from '../rules/staff-notification-settings.rules.js';
import { StaffNoticeReader } from './staff-notice-reader.service.js';
import { StaffNotificationSettingsService } from './staff-notification-settings.service.js';
import { StaffNotificationService } from './staff-notification.service.js';

/** «2», «1,5»: stock in the email as people write it. */
const QUANTITY_FORMAT = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 3,
});

/**
 * Delivers a due notification: checks access again, works out what folded colleague changes add
 * up to, puts the row into the feed and queues the email the person wants.
 */
@Injectable()
export class StaffNotificationDeliveryService {
  private readonly logger = new Logger(StaffNotificationDeliveryService.name);
  private readonly frontendDomain: string;

  constructor(
    private readonly rows: StaffNotificationService,
    private readonly settings: StaffNotificationSettingsService,
    private readonly reader: StaffNoticeReader,
    private readonly access: AccessService,
    private readonly users: UserService,
    private readonly locations: LocationService,
    private readonly notifications: NotificationsService,
    config: ConfigService,
  ) {
    this.frontendDomain = config.get<IFrontendConfig>('frontend')!.domain;
  }

  /** Does nothing for a delivered row or one postponed past `now`: its own job comes later. */
  async process(id: string, now = new Date()): Promise<void> {
    const row = await this.rows.find(id);
    if (!row || row.deliveredAt || row.deliverAt > now) return;
    const access = await this.access.bookingReadAccess(
      row.userId,
      row.locationId,
    );
    if (!access) return this.drop(row, 'no access');
    const preferences = staffNotificationPreferences(
      await this.settings.find(row.userId, row.locationId),
      access,
    );
    const content = await this.content(row);
    if (!content) return this.drop(row, 'nothing changed');
    const { event, payload } = content;
    if (!mayReceive(event, access)) return this.drop(row, 'no access');
    if (!wantsEvent(preferences, event)) return this.drop(row, 'switched off');
    const email = wantsEmail(preferences, event)
      ? await this.email(row, event, payload, access)
      : null;
    const inApp = wantsInApp(preferences, event);
    const delivered = await this.rows.transaction(async (tx) => {
      // Bell off, email on: nothing for the feed, only the email.
      const taken = inApp
        ? await this.rows.markDelivered(row, event, payload, !!email, now, tx)
        : await this.rows.consume(row, tx);
      if (!taken) return false;
      if (email) await this.notifications.enqueue(email, tx);
      return true;
    });
    if (delivered)
      this.logger.log(
        `staff notification delivered: id=${row.id} userId=${row.userId} event=${event} email=${!!email} bell=${inApp}`,
      );
  }

  /** The event and its text data; null when colleague changes added up to nothing. */
  private async content(row: StaffNotification): Promise<{
    event: StaffNotificationEvent;
    payload: StaffNotificationPayload;
  } | null> {
    if (!row.coalesce)
      return row.event
        ? {
            event: row.event,
            payload: row.payload as unknown as StaffNotificationPayload,
          }
        : null;
    const booking = row.bookingId
      ? await this.reader.booking(row.bookingId)
      : null;
    const outcome = coalescedOutcome(
      baselineState(row.baseline as unknown as StaffNoticeBaseline | null),
      bookingState(booking),
      row.userId,
    );
    if (!outcome) return null;
    return {
      event: outcome.event,
      payload: bookingPayload(booking, {
        previousStartAt: outcome.previousStartAt,
      }),
    };
  }

  /** Null when the person has no email or the notification has no visit to show. */
  private async email(
    row: StaffNotification,
    event: StaffNotificationEvent,
    payload: StaffNotificationPayload,
    access: BookingReadAccess,
  ): Promise<
    | StaffBookingNotification
    | StaffSmsServiceNotification
    | StaffLowStockNotification
    | null
  > {
    if (event === StaffNotificationEvent.SMS_SERVICE_FAILED)
      return this.smsServiceEmail(row, payload, access);
    if (event === StaffNotificationEvent.LOW_STOCK)
      return this.lowStockEmail(row, payload, access);
    const variant = staffEmailVariant(event, row.byClient);
    if (!variant || !row.bookingId || !payload.startAt || !payload.endAt)
      return null;
    const [user] = await this.users.findAccessParticipants([row.userId]);
    if (!user?.email) return null;
    const location = await this.locations.findById(row.locationId);
    return new StaffBookingNotification({
      event: variant,
      recipientEmail: user.email,
      recipientFirstName: user.firstName,
      bookingId: row.bookingId,
      locationId: row.locationId,
      locationName: access.locationCount > 1 ? location.name : null,
      clientName: payload.clientName,
      serviceTitle: payload.serviceTitle ?? '',
      staffName: payload.staffName ?? '',
      startAt: new Date(payload.startAt),
      endAt: new Date(payload.endAt),
      timezone: location.timezone,
      previousStartAt: payload.previousStartAt
        ? new Date(payload.previousStartAt)
        : null,
      rating: payload.rating,
      smsLabel: payload.smsKind ? STAFF_SMS_KIND_LABELS[payload.smsKind] : null,
      bookingUrl: new URL(
        `/app/locations/${row.locationId}/bookings/${row.bookingId}`,
        this.frontendDomain,
      ).toString(),
    });
  }

  private async smsServiceEmail(
    row: StaffNotification,
    payload: StaffNotificationPayload,
    access: BookingReadAccess,
  ): Promise<StaffSmsServiceNotification | null> {
    if (!payload.smsProvider || !payload.smsError) return null;
    const [user] = await this.users.findAccessParticipants([row.userId]);
    if (!user?.email) return null;
    const location = await this.locations.findById(row.locationId);
    return new StaffSmsServiceNotification({
      recipientEmail: user.email,
      recipientFirstName: user.firstName,
      locationId: row.locationId,
      locationName: access.locationCount > 1 ? location.name : null,
      providerName: STAFF_SMS_PROVIDER_NAMES[payload.smsProvider],
      error: payload.smsError,
      settingsUrl: new URL(
        `/app/locations/${row.locationId}/notifications`,
        this.frontendDomain,
      ).toString(),
    });
  }

  private async lowStockEmail(
    row: StaffNotification,
    payload: StaffNotificationPayload,
    access: BookingReadAccess,
  ): Promise<StaffLowStockNotification | null> {
    const products = payload.products ?? [];
    if (!products.length) return null;
    const [user] = await this.users.findAccessParticipants([row.userId]);
    if (!user?.email) return null;
    const location = await this.locations.findById(row.locationId);
    const listed = products.slice(0, STAFF_LOW_STOCK_EMAIL_PRODUCTS);
    return new StaffLowStockNotification({
      recipientEmail: user.email,
      recipientFirstName: user.firstName,
      locationId: row.locationId,
      locationName: access.locationCount > 1 ? location.name : null,
      variant: products.length > 1 ? 'MANY' : 'ONE',
      productName: products[0].name,
      products: listed.map((product) => ({
        name: product.name,
        unit: product.unit,
        quantityOnHand: QUANTITY_FORMAT.format(Number(product.quantityOnHand)),
        reorderLevel: QUANTITY_FORMAT.format(Number(product.reorderLevel)),
      })),
      moreCount: products.length - listed.length,
      stockUrl: new URL(
        `/app/locations/${row.locationId}/inventory?stock=low`,
        this.frontendDomain,
      ).toString(),
    });
  }

  private async drop(row: StaffNotification, reason: string): Promise<void> {
    await this.rows.discard(row);
    this.logger.log(
      `staff notification dropped: id=${row.id} userId=${row.userId} reason=${reason}`,
    );
  }
}
