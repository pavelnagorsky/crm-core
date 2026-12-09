import { HttpStatus, Injectable } from '@nestjs/common';
import {
  BookingClientNotice,
  Prisma,
  SmsMessage,
  SmsMessageKind,
} from '@prisma/client';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../shared/validation/error-codes.enum.js';
import { SMS_DEFAULT_TEXTS } from './constants/sms-default-texts.js';
import {
  CERTIFICATE_LINK_TEXT_FIELD,
  smsEventSetting,
} from './constants/sms-event-settings.constants.js';
import { BookingSmsDto } from './dto/booking-sms.dto.js';
import { BookingSmsSummary } from './interfaces/booking-sms-summary.interface.js';
import { BookingNoticeBefore } from './interfaces/booking-notice-before.interface.js';
import { BookingNoticeBooking } from './interfaces/booking-notice-booking.interface.js';
import { BookingNoticeState } from './interfaces/booking-notice-state.interface.js';
import { QueueAbonementSmsInput } from './interfaces/queue-abonement-sms-input.interface.js';
import { QueueCertificateSmsInput } from './interfaces/queue-certificate-sms-input.interface.js';
import { SmsCertificateKind } from './interfaces/sms-certificate-kind.interface.js';
import { composeAbonementSms } from './rules/sms-abonement-compose.rules.js';
import { composeCertificateSms } from './rules/sms-certificate-compose.rules.js';
import { eventSendAt } from './rules/sms-night.rules.js';
import { BookingNoticePreviewService } from './services/booking-notice-preview.service.js';
import { BookingNoticeService } from './services/booking-notice.service.js';
import { BookingShortLinkService } from './services/booking-short-link.service.js';
import { ClientNotificationSettingsService } from './services/client-notification-settings.service.js';
import { SmsLocationService } from './services/sms-location.service.js';
import { SmsReadyConnectionService } from './services/sms-ready-connection.service.js';
import { SmsMessageService } from './services/sms-message.service.js';
import { SmsOutboxService } from './services/sms-outbox.service.js';

/** SMS in the booking card. */
const RECENT_PER_BOOKING = 5;

/**
 * What other modules ask of client notifications: settings, links, the SMS log, certificate SMS,
 * the pending notice of a staff change.
 */
@Injectable()
export class ClientNotificationsFacade {
  constructor(
    private readonly settings: ClientNotificationSettingsService,
    private readonly readyConnections: SmsReadyConnectionService,
    private readonly locations: SmsLocationService,
    private readonly messages: SmsMessageService,
    private readonly outbox: SmsOutboxService,
    private readonly shortLinks: BookingShortLinkService,
    private readonly notices: BookingNoticeService,
    private readonly noticePreview: BookingNoticePreviewService,
  ) {}

  /** The notice of a staff change still waiting to go to the client, null when none. */
  pendingNotice(bookingId: string): Promise<BookingClientNotice | null> {
    return this.notices.find(bookingId);
  }

  /** The waiting notices of the bookings, by booking id. */
  pendingNotices(
    bookingIds: readonly string[],
  ): Promise<Map<string, BookingClientNotice>> {
    return this.notices.findMany(bookingIds);
  }

  /**
   * The notice staff creating the booking queues, for the answer to the creation: the notice
   * itself is written when the event is handled. Nothing is written here.
   */
  expectedNoticeOnCreate(
    booking: BookingNoticeBooking,
  ): Promise<BookingNoticeState | null> {
    return this.noticePreview.created(booking);
  }

  /**
   * The notice a staff edit of the booking leaves waiting, for the answer to the edit.
   * `pending` is `pendingNotice` read before the edit. Nothing is written here.
   */
  expectedNoticeAfterEdit(
    pending: BookingNoticeState | null,
    before: BookingNoticeBefore,
    after: BookingNoticeBooking,
  ): Promise<BookingNoticeState | null> {
    return this.noticePreview.edited(pending, before, after);
  }

  /** The notice a staff cancellation leaves waiting for the client. */
  expectedNoticeOnCancel(
    pending: BookingNoticeState | null,
    booking: BookingNoticeBooking,
    at: Date,
  ): Promise<BookingNoticeState | null> {
    return this.noticePreview.cancelled(pending, booking, at);
  }

  /** Booking id of a short link code (`/v/<code>`); null when unknown or the booking is deleted. */
  resolveShortLink(code: string): Promise<string | null> {
    return this.shortLinks.resolve(code);
  }

  /** The short link of a booking with the scheme (`https://klendo.by/v/<code>`), created on first use. */
  shortLink(bookingId: string): Promise<string> {
    return this.shortLinks.absoluteUrl(bookingId);
  }

  /** The newest review request SMS of the booking. */
  latestReviewRequestSms(bookingId: string): Promise<SmsMessage | null> {
    return this.messages.latestOfKind(bookingId, SmsMessageKind.REVIEW_REQUEST);
  }

  /** SMS can go out from the location: an ACTIVE connection with a sender name. */
  async smsReady(locationId: string): Promise<boolean> {
    return (await this.readyConnections.find(locationId)) !== null;
  }

  /** Whether the email about a certificate is on at the location (the client must have an address). */
  async certificateEmailEnabled(
    locationId: string,
    kind: Extract<
      SmsCertificateKind,
      'CERTIFICATE_REDEEMED' | 'CERTIFICATE_EXPIRING'
    >,
  ): Promise<boolean> {
    const row = await this.settings.get(locationId);
    return kind === SmsMessageKind.CERTIFICATE_REDEEMED
      ? row.emailCertificateRedeemed
      : row.emailCertificateExpiring;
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
    const connection = await this.readyConnections.find(input.locationId);
    if (!connection) {
      if (manual)
        throw new AppException(
          ErrorCode.SMS_NOT_CONNECTED,
          HttpStatus.CONFLICT,
        );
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
      : this.messages.transaction((inner) =>
          this.outbox.enqueue(message, inner),
        );
  }

  /** Whether the email about an expiring abonement is on at the location (the client must have an address). */
  async abonementEmailEnabled(locationId: string): Promise<boolean> {
    return (await this.settings.get(locationId)).emailAbonementExpiring;
  }

  /**
   * The SMS about an expiring abonement from the location. It goes only when its switch is on
   * and SMS are connected, otherwise null. Night messages wait for 9:00. Inside `tx` the
   * message is queued only if the transaction commits.
   */
  async queueAbonementSms(
    input: QueueAbonementSmsInput,
    tx?: Prisma.TransactionClient,
  ): Promise<SmsMessage | null> {
    const row = await this.settings.get(input.locationId);
    if (!row.smsAbonementExpiring) return null;
    const connection = await this.readyConnections.find(input.locationId);
    if (!connection || !input.phone.trim()) return null;
    const profile = await this.locations.profile(input.locationId);
    const message = composeAbonementSms({
      input,
      template:
        row.textAbonementExpiring ??
        SMS_DEFAULT_TEXTS[SmsMessageKind.ABONEMENT_EXPIRING],
      salon: profile.salon,
      values: input.values,
      provider: connection.provider,
      sender: connection.sender,
      sendAt: eventSendAt(new Date(), profile.timezone),
    });
    return tx
      ? this.outbox.enqueue(message, tx)
      : this.messages.transaction((inner) =>
          this.outbox.enqueue(message, inner),
        );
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
}
