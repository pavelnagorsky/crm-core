import { HttpStatus, Injectable } from '@nestjs/common';
import {
  Prisma,
  SmsMessage,
  SmsMessageKind,
} from '@prisma/client';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../shared/validation/error-codes.enum.js';
import { SMS_BONUS_KINDS, SMS_DEFAULT_TEXTS } from './constants/sms-default-texts.js';
import {
  CERTIFICATE_LINK_TEXT_FIELD,
  smsEventSetting,
} from './constants/sms-event-settings.constants.js';
import { BookingSmsDto } from './dto/booking-sms.dto.js';
import { BookingSmsOutlook } from './interfaces/booking-sms-outlook.interface.js';
import { BookingSmsSummary } from './interfaces/booking-sms-summary.interface.js';
import { BookingNoticeBooking } from './interfaces/booking-notice-booking.interface.js';
import { BookingNoticeSubject } from './interfaces/booking-notice-subject.interface.js';
import { KnownBooking } from './interfaces/known-booking.interface.js';
import { PendingNotice } from './interfaces/pending-notice.interface.js';
import { QueueAbonementSmsInput } from './interfaces/queue-abonement-sms-input.interface.js';
import { QueueBonusSmsInput } from './interfaces/queue-bonus-sms-input.interface.js';
import { SmsBonusKind } from './interfaces/sms-bonus-kind.interface.js';
import { QueueCertificateSmsInput } from './interfaces/queue-certificate-sms-input.interface.js';
import { SmsCertificateKind } from './interfaces/sms-certificate-kind.interface.js';
import { composeAbonementSms } from './rules/sms-abonement-compose.rules.js';
import { composeBonusSms } from './rules/sms-bonus-compose.rules.js';
import { composeCertificateSms } from './rules/sms-certificate-compose.rules.js';
import { eventSendAt } from './rules/sms-night.rules.js';
import { BookingNoticePreviewService } from './services/booking-notice-preview.service.js';
import { BookingNoticeService } from './services/booking-notice.service.js';
import { BookingShortLinkService } from './services/booking-short-link.service.js';
import { BookingSmsOutlookService } from './services/booking-sms-outlook.service.js';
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
    private readonly smsOutlook: BookingSmsOutlookService,
  ) {}

  /** What the client knows of the booking, read before a write whose events change it. */
  knownBooking(bookingId: string): Promise<KnownBooking | null> {
    return this.noticePreview.known(bookingId);
  }

  /** The notices of staff changes still waiting to go to the clients, by booking id. */
  pendingNotices(
    bookings: readonly (BookingNoticeSubject & { id: string })[],
  ): Promise<Map<string, PendingNotice>> {
    return this.noticePreview.pending(bookings, new Date());
  }

  /** The notice still waiting to go to the client of the booking, null when none. */
  async pendingNotice(
    booking: BookingNoticeSubject & { id: string },
  ): Promise<PendingNotice | null> {
    return (await this.pendingNotices([booking])).get(booking.id) ?? null;
  }

  /**
   * The notice the booking just written leaves waiting for the client, for the answer to the
   * write: `known` is `knownBooking` read before it (null for a new booking), `at` when it was
   * written. Nothing is written here.
   */
  expectedNotice(
    known: KnownBooking | null,
    booking: BookingNoticeBooking,
    at: Date,
  ): Promise<PendingNotice | null> {
    return this.noticePreview.expected(known, booking, at);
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

  /** The SMS the guest of the booking will get from now on, for the guest booking screen. */
  bookingSmsOutlook(bookingId: string): Promise<BookingSmsOutlook> {
    return this.smsOutlook.outlook(bookingId);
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

  /** Whether the email about bonuses or a level of this kind is on at the location. */
  async bonusEmailEnabled(locationId: string, kind: SmsBonusKind): Promise<boolean> {
    const row = await this.settings.get(locationId);
    switch (kind) {
      case SmsMessageKind.BONUS_EARNED:
        return row.emailBonusEarned;
      case SmsMessageKind.BONUS_REFERRAL:
        return row.emailBonusReferral;
      case SmsMessageKind.BONUS_EXPIRING:
        return row.emailBonusExpiring;
      case SmsMessageKind.LEVEL_UP:
        return row.emailLevelUp;
      case SmsMessageKind.LEVEL_EXPIRING:
        return row.emailLevelExpiring;
    }
  }

  /**
   * SMS about bonuses reach the clients of the location: SMS are connected and at least one SMS
   * about bonuses and levels is on (docs/loyalty-stage2-api.md, section 12, «Охват»).
   */
  async bonusSmsOn(locationId: string): Promise<boolean> {
    const row = await this.settings.get(locationId);
    const anyOn = SMS_BONUS_KINDS.some((kind) => row[smsEventSetting(kind).toggle]);
    return anyOn && (await this.smsReady(locationId));
  }

  /**
   * The SMS about bonuses or a level from the location. It goes only when its switch is on (or the
   * staff asked for it, `ignoreSwitch`) and SMS are connected, otherwise null. Night messages wait
   * for 9:00. Inside `tx` the message is queued only if the transaction commits.
   */
  async queueBonusSms(
    input: QueueBonusSmsInput,
    tx?: Prisma.TransactionClient,
  ): Promise<SmsMessage | null> {
    const row = await this.settings.get(input.locationId);
    const setting = smsEventSetting(input.kind);
    if (!input.ignoreSwitch && !row[setting.toggle]) return null;
    const connection = await this.readyConnections.find(input.locationId);
    if (!connection || !input.phone.trim()) return null;
    const profile = await this.locations.profile(input.locationId);
    const message = composeBonusSms({
      input,
      template: row[setting.text] ?? SMS_DEFAULT_TEXTS[input.kind],
      salon: profile.salon,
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
