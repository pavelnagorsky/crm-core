import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  BookingStatus,
  Prisma,
  SmsConnectionStatus,
  SmsMessage,
  SmsMessageKind,
} from '@prisma/client';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../shared/validation/error-codes.enum.js';
import { ActiveSmsConnection } from '../sms-connection/interfaces/active-sms-connection.interface.js';
import { SmsConnectionFacade } from '../sms-connection/sms-connection.facade.js';
import { SMS_DEFAULT_TEXTS } from './constants/sms-default-texts.js';
import {
  CERTIFICATE_LINK_TEXT_FIELD,
  smsEventSetting,
} from './constants/sms-event-settings.constants.js';
import { BookingSmsDto } from './dto/booking-sms.dto.js';
import { BookingSmsSummary } from './interfaces/booking-sms-summary.interface.js';
import { ClientEmailSettings } from './interfaces/client-email-settings.interface.js';
import { QueueCertificateSmsInput } from './interfaces/queue-certificate-sms-input.interface.js';
import { SmsBooking } from './interfaces/sms-booking.interface.js';
import { SmsCertificateKind } from './interfaces/sms-certificate-kind.interface.js';
import { SmsSelfEventKind } from './interfaces/sms-self-event-kind.interface.js';
import { SmsStaffNoticeKind } from './interfaces/sms-staff-notice-kind.interface.js';
import { composeBookingSms } from './rules/sms-compose.rules.js';
import { composeCertificateSms } from './rules/sms-certificate-compose.rules.js';
import { usesLink } from './rules/sms-link.rules.js';
import { eventSendAt } from './rules/sms-night.rules.js';
import { BookingShortLinkService } from './services/booking-short-link.service.js';
import { ClientNotificationSettingsService } from './services/client-notification-settings.service.js';
import { SmsLocationService } from './services/sms-location.service.js';
import { SmsMessageService } from './services/sms-message.service.js';
import { SmsOutboxService } from './services/sms-outbox.service.js';

/** SMS in the booking card. */
const RECENT_PER_BOOKING = 5;

/** What `bookings` asks of client notifications. */
@Injectable()
export class ClientNotificationsFacade {
  private readonly logger = new Logger(ClientNotificationsFacade.name);

  constructor(
    private readonly settings: ClientNotificationSettingsService,
    private readonly connections: SmsConnectionFacade,
    private readonly locations: SmsLocationService,
    private readonly messages: SmsMessageService,
    private readonly outbox: SmsOutboxService,
    private readonly shortLinks: BookingShortLinkService,
  ) {}

  /**
   * SMS about a confirmed online booking, a reschedule by the client or a confirmed request,
   * in the transaction of the change. A request (PENDING) gets nothing.
   */
  queueSelfEvent(
    tx: Prisma.TransactionClient,
    booking: SmsBooking,
    kind: SmsSelfEventKind,
  ): Promise<void> {
    return this.queue(tx, booking, kind, BookingStatus.CONFIRMED);
  }

  /** SMS about a staff change, when the bookings cron sends the client notice. */
  queueStaffNotice(
    tx: Prisma.TransactionClient,
    booking: SmsBooking,
    kind: SmsStaffNoticeKind,
  ): Promise<void> {
    return this.queue(
      tx,
      booking,
      kind,
      kind === SmsMessageKind.STAFF_CANCELLED
        ? BookingStatus.CANCELLED
        : BookingStatus.CONFIRMED,
    );
  }

  async emailSettings(locationId: string): Promise<ClientEmailSettings> {
    const row = await this.settings.get(locationId);
    return {
      staffCreated: row.emailStaffCreated,
      staffRescheduled: row.emailStaffRescheduled,
      staffCancelled: row.emailStaffCancelled,
    };
  }

  /** Booking id of a short link code (`/v/<code>`); null when unknown or the booking is deleted. */
  resolveShortLink(code: string): Promise<string | null> {
    return this.shortLinks.resolve(code);
  }

  /** The short link of a booking with the scheme (`https://klendo.by/v/<code>`), created on first use. */
  shortLink(bookingId: string): Promise<string> {
    return this.shortLinks.absoluteUrl(bookingId);
  }

  /**
   * SMS asking the client of a completed visit for a review, in the transaction that marks the
   * booking asked. Goes when the event is on, SMS are connected and the client has a phone; at
   * night it waits for 9:00. The caller checks that reviews are on and the visit is not reviewed.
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
    const row = await this.settings.get(booking.locationId);
    if (!row[setting.toggle]) return;
    const connection = await this.readyConnection(booking.locationId);
    if (!connection) return;
    const profile = await this.locations.profile(booking.locationId);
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

  /** The newest review request SMS of the booking. */
  latestReviewRequestSms(bookingId: string): Promise<SmsMessage | null> {
    return this.messages.latestOfKind(bookingId, SmsMessageKind.REVIEW_REQUEST);
  }

  /** SMS can go out from the location: an ACTIVE connection with a sender name. */
  async smsReady(locationId: string): Promise<boolean> {
    return (await this.readyConnection(locationId)) !== null;
  }

  /** Whether the email about a certificate is on at the location (the client must have an address). */
  async certificateEmailEnabled(
    locationId: string,
    kind: Extract<SmsCertificateKind, 'CERTIFICATE_REDEEMED' | 'CERTIFICATE_EXPIRING'>,
  ): Promise<boolean> {
    const row = await this.settings.get(locationId);
    return kind === SmsMessageKind.CERTIFICATE_REDEEMED
      ? row.emailCertificateRedeemed
      : row.emailCertificateExpiring;
  }

  /** An SMS of this kind was queued for the certificate: the mark of a one-off notice. */
  hasCertificateSms(
    accountId: string,
    kind: SmsCertificateKind,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    return this.messages.existsForAccount(accountId, kind, tx);
  }

  /**
   * SMS about a certificate. `CERTIFICATE_LINK` is sent by hand: it needs the connection (409
   * SMS_NOT_CONNECTED) and has no switch. The automatic kinds go only when their switch is on
   * and SMS are connected, otherwise null. Night messages wait for 9:00. Inside `tx` the message
   * is queued only if the transaction commits.
   */
  async queueCertificateSms(
    input: QueueCertificateSmsInput,
    tx?: Prisma.TransactionClient,
  ): Promise<SmsMessage | null> {
    const manual = input.kind === SmsMessageKind.CERTIFICATE_LINK;
    const row = await this.settings.get(input.locationId);
    const setting = manual ? null : smsEventSetting(input.kind);
    if (setting && !row[setting.toggle]) return null;
    const connection = await this.readyConnection(input.locationId);
    if (!connection) {
      if (manual)
        throw new AppException(ErrorCode.SMS_NOT_CONNECTED, HttpStatus.CONFLICT);
      return null;
    }
    if (!input.phone.trim()) return null;
    const profile = await this.locations.profile(input.locationId);
    const template =
      (setting ? row[setting.text] : row[CERTIFICATE_LINK_TEXT_FIELD]) ??
      SMS_DEFAULT_TEXTS[input.kind];
    const message = composeCertificateSms({
      input,
      template,
      salon: profile.salon,
      values: input.values,
      provider: connection.provider,
      sender: connection.sender,
      sendAt: eventSendAt(new Date(), profile.timezone),
    });
    return tx
      ? this.outbox.enqueue(message, tx)
      : this.messages.transaction((inner) => this.outbox.enqueue(message, inner));
  }

  async smsSummary(
    bookingIds: string[],
  ): Promise<Map<string, BookingSmsSummary>> {
    const recent = await this.messages.recentByBookings(
      bookingIds,
      RECENT_PER_BOOKING,
    );
    return new Map(
      [...recent].map(([bookingId, list]) => [
        bookingId,
        {
          problem: this.messages.isProblem(list[0]),
          recent: list.map(BookingSmsDto.fromEntity),
        },
      ]),
    );
  }

  private async queue(
    tx: Prisma.TransactionClient,
    booking: SmsBooking,
    kind: SmsSelfEventKind | SmsStaffNoticeKind,
    status: BookingStatus,
  ): Promise<void> {
    const now = new Date();
    if (
      booking.status !== status ||
      !booking.clientPhone?.trim() ||
      booking.startAt <= now
    )
      return;
    const setting = smsEventSetting(kind);
    const row = await this.settings.get(booking.locationId);
    if (!row[setting.toggle]) return;
    const connection = await this.readyConnection(booking.locationId);
    if (!connection) return;
    const profile = await this.locations.profile(booking.locationId);
    // A message still waiting for the morning tells an older state.
    await this.messages.deleteWaitingEvents(booking.id, tx);
    const sendAt = eventSendAt(now, profile.timezone);
    // A night message for a visit before 9:00 is not sent.
    if (sendAt >= booking.startAt) {
      this.logger.log(
        `sms skipped, visit before the morning: bookingId=${booking.id} kind=${kind}`,
      );
      return;
    }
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
  }

  /** The connection when SMS can go out: ACTIVE with a sender name. */
  private async readyConnection(
    locationId: string,
  ): Promise<(ActiveSmsConnection & { sender: string }) | null> {
    const connection = await this.connections.active(locationId);
    if (
      !connection ||
      connection.status !== SmsConnectionStatus.ACTIVE ||
      !connection.sender
    )
      return null;
    return { ...connection, sender: connection.sender };
  }
}
