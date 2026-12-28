import { Injectable, Logger } from '@nestjs/common';
import { BookingStatus, Prisma, SmsMessageKind } from '@prisma/client';
import { SMS_DEFAULT_TEXTS } from '../constants/sms-default-texts.js';
import { smsEventSetting } from '../constants/sms-event-settings.constants.js';
import { BookingEventSmsKind } from '../interfaces/booking-event-sms-kind.type.js';
import { MessageBooking } from '../interfaces/message-booking.interface.js';
import { SmsBooking } from '../interfaces/sms-booking.interface.js';
import {
  isStillTrue,
  smsStatuses,
} from '../rules/booking-message-fit.rules.js';
import { composeBookingSms } from '../rules/sms-compose.rules.js';
import { usesLink } from '../rules/sms-link.rules.js';
import { eventSendAt } from '../rules/sms-night.rules.js';
import { BookingShortLinkService } from './booking-short-link.service.js';
import { ClientNotificationSettingsService } from './client-notification-settings.service.js';
import { SmsLocationService } from './sms-location.service.js';
import { SmsMessageService } from './sms-message.service.js';
import { SmsOutboxService } from './sms-outbox.service.js';
import { SmsReadyConnectionService } from './sms-ready-connection.service.js';

/** SMS about a booking event, queued in the transaction that handles the event. */
@Injectable()
export class BookingSmsService {
  private readonly logger = new Logger(BookingSmsService.name);

  constructor(
    private readonly settings: ClientNotificationSettingsService,
    private readonly connections: SmsReadyConnectionService,
    private readonly locations: SmsLocationService,
    private readonly messages: SmsMessageService,
    private readonly outbox: SmsOutboxService,
    private readonly shortLinks: BookingShortLinkService,
  ) {}

  /**
   * SMS about what the client did, a confirmed request or a staff change. Goes for a confirmed
   * visit ahead (a cancel notice: a cancelled one) with a phone, when the event is on and SMS
   * are connected. At night it waits for 9:00; a visit before then gets nothing. True when queued.
   */
  async queueEvent(
    tx: Prisma.TransactionClient,
    booking: SmsBooking,
    kind: BookingEventSmsKind,
  ): Promise<boolean> {
    const way = await this.wayOut(booking, kind, new Date(), tx);
    if (!way) return false;
    const { row, connection, profile, sendAt } = way;
    // A message still waiting for the morning tells an older state.
    await this.messages.deleteWaitingEvents(booking.id, tx);
    // A night message for a visit before 9:00 is not sent.
    if (sendAt >= booking.startAt) {
      this.logger.log(
        `sms skipped, visit before the morning: bookingId=${booking.id} kind=${kind}`,
      );
      return false;
    }
    const setting = smsEventSetting(kind);
    const template = row[setting.text] ?? SMS_DEFAULT_TEXTS[setting.kind];
    await this.outbox.enqueue(
      composeBookingSms({
        booking,
        kind,
        template,
        link: usesLink(template)
          ? await this.shortLinks.url(booking.id, tx)
          : '',
        profile,
        provider: connection.provider,
        sender: connection.sender,
        sendAt,
        reminderKey: null,
      }),
      tx,
    );
    return true;
  }

  /** Whether `queueEvent` at `at` would queue an SMS. */
  async canQueue(
    booking: MessageBooking,
    kind: BookingEventSmsKind,
    at: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const way = await this.wayOut(booking, kind, at, tx);
    return way !== null && way.sendAt < booking.startAt;
  }

  private async wayOut(
    booking: MessageBooking,
    kind: BookingEventSmsKind,
    now: Date,
    tx?: Prisma.TransactionClient,
  ) {
    if (
      !isStillTrue(booking, smsStatuses(kind), now) ||
      !booking.clientPhone?.trim()
    )
      return null;
    const row = await this.settings.get(booking.locationId, tx);
    if (!row[smsEventSetting(kind).toggle]) return null;
    const connection = await this.connections.find(booking.locationId, tx);
    if (!connection) return null;
    const profile = await this.locations.profile(booking.locationId, tx);
    return {
      row,
      connection,
      profile,
      sendAt: eventSendAt(now, profile.timezone),
    };
  }

  /**
   * SMS asking the client of a completed visit for a review. Goes when the event is on, SMS
   * are connected and the client has a phone; at night it waits for 9:00. The caller checks
   * that reviews are on and the visit is not reviewed.
   */
  async queueReviewRequest(
    tx: Prisma.TransactionClient,
    booking: SmsBooking,
  ): Promise<void> {
    if (
      booking.status !== BookingStatus.COMPLETED ||
      !booking.clientPhone?.trim()
    )
      return;
    const setting = smsEventSetting(SmsMessageKind.REVIEW_REQUEST);
    const row = await this.settings.get(booking.locationId, tx);
    if (!row[setting.toggle]) return;
    const connection = await this.connections.find(booking.locationId, tx);
    if (!connection) return;
    const profile = await this.locations.profile(booking.locationId, tx);
    const template = row[setting.text] ?? SMS_DEFAULT_TEXTS[setting.kind];
    await this.outbox.enqueue(
      composeBookingSms({
        booking,
        kind: setting.kind,
        template,
        link: usesLink(template)
          ? await this.shortLinks.url(booking.id, tx)
          : '',
        profile,
        provider: connection.provider,
        sender: connection.sender,
        sendAt: eventSendAt(new Date(), profile.timezone),
        reminderKey: null,
      }),
      tx,
    );
  }
}
