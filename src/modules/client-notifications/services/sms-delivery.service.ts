import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BookingStatus,
  SmsConnectionStatus,
  SmsMessage,
  SmsMessageKind,
  SmsMessageStatus,
  SmsProviderKind,
} from '@prisma/client';
import { INotificationsConfig } from '../../../config/interfaces/notifications-config.interface.js';
import { SmsErrorCode } from '../../../shared/sms/enums/sms-error-code.enum.js';
import { SmsGatewaySendStatus } from '../../../shared/sms/enums/sms-gateway-send-status.enum.js';
import { smsServiceError } from '../../../shared/sms/sms-service-error.js';
import { BookingReachService } from '../../bookings/services/booking-reach.service.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import {
  SMS_ERROR_AUTH_FAILED,
  SMS_ERROR_NO_SENDER,
  SMS_ERROR_UNAVAILABLE,
} from '../constants/sms-queue.constants.js';
import {
  isStillTrue,
  smsStatuses,
} from '../rules/booking-message-fit.rules.js';
import { SmsJobContext } from '../interfaces/sms-job-context.interface.js';
import { SmsBookingReader } from './sms-booking-reader.service.js';
import { SmsFailureService } from './sms-failure.service.js';
import { SmsMailingReader } from './sms-mailing-reader.service.js';
import { SmsLocationService } from './sms-location.service.js';
import { SmsMessageService } from './sms-message.service.js';

/** Scenario messages: a client who booked by himself does not need the reminder any more. */
const MAILING_SCENARIO_KINDS = new Set<SmsMessageKind>([
  SmsMessageKind.MAILING_REPEAT,
  SmsMessageKind.MAILING_LAPSED,
  SmsMessageKind.MAILING_BIRTHDAY,
]);

/** Our codes of a broken connection: every queued message fails with them at once. */
const CONNECTION_ERRORS = new Set([SMS_ERROR_AUTH_FAILED, SMS_ERROR_NO_SENDER]);

/** Not about one message: the connection is broken, or the service refuses the whole account. */
function isConnectionError(errorCode: string): boolean {
  return CONNECTION_ERRORS.has(errorCode) || !!smsServiceError(errorCode);
}

/** Sends queued SMS: one attempt per job, or once for the test SMS. */
@Injectable()
export class SmsDeliveryService {
  private readonly logger = new Logger(SmsDeliveryService.name);
  readonly enabled: boolean;

  constructor(
    private readonly messages: SmsMessageService,
    private readonly connections: SmsConnectionFacade,
    private readonly bookings: SmsBookingReader,
    private readonly locations: SmsLocationService,
    private readonly reviews: ReviewsFacade,
    private readonly failures: SmsFailureService,
    private readonly mailings: SmsMailingReader,
    private readonly reach: BookingReachService,
    config: ConfigService,
  ) {
    this.enabled = config.get<INotificationsConfig>(
      'notificationsConfig',
    )!.clientNotificationsEnabled;
  }

  /**
   * One attempt. Throws only to have pg-boss retry a network failure before the service took
   * the message; anything else finishes the message.
   */
  async process(messageId: string, job: SmsJobContext): Promise<void> {
    const message = await this.messages.find(messageId);
    // A finished message does nothing.
    if (!message || message.status !== SmsMessageStatus.QUEUED) return;
    // An earlier attempt took the message and stopped before its result: it may have gone out.
    if (message.attempts > 0 && message.errorCode !== SMS_ERROR_UNAVAILABLE) {
      await this.messages.finish(message.id, SmsMessageStatus.UNKNOWN, null);
      return;
    }

    const connection = await this.connections.active(message.locationId);
    if (!connection || connection.status !== SmsConnectionStatus.ACTIVE)
      return this.fail(message, SMS_ERROR_AUTH_FAILED);
    if (!connection.sender) return this.fail(message, SMS_ERROR_NO_SENDER);
    if (!(await this.stillWanted(message)))
      return this.messages.discard(message.id);

    if (
      !(await this.messages.startAttempt(
        message,
        connection.provider,
        connection.sender,
      ))
    )
      return;

    if (!this.enabled) {
      this.logger.log(
        `[SMS muted] messageId=${message.id} kind=${message.kind} text="${message.text}"`,
      );
      return this.sent(message, null);
    }

    const result = await connection.gateway.send({
      phone: message.phone,
      text: message.text,
      sender: connection.sender,
    });
    switch (result.status) {
      case SmsGatewaySendStatus.SENT:
        await this.sent(message, result.providerMessageId);
        await this.connections.serviceWorks(message.locationId);
        return;
      case SmsGatewaySendStatus.UNKNOWN:
        this.logger.warn(
          `SMS fate unknown: messageId=${message.id} detail=${result.detail}`,
        );
        await this.messages.finish(message.id, SmsMessageStatus.UNKNOWN, null);
        return;
      case SmsGatewaySendStatus.REJECTED:
        this.logger.warn(
          `SMS rejected: messageId=${message.id} error=${result.error} detail=${result.detail}`,
        );
        return this.refused(
          message,
          connection.provider,
          result.error ?? SmsErrorCode.OTHER,
        );
      case SmsGatewaySendStatus.RETRY:
        this.logger.warn(
          `SMS service unavailable: messageId=${message.id} lastAttempt=${job.lastAttempt} detail=${result.detail}`,
        );
        if (job.lastAttempt) return this.fail(message, SMS_ERROR_UNAVAILABLE);
        await this.messages.markRetrying(message.id);
        throw new Error(`SMS service unavailable: ${result.detail}`);
    }
  }

  private async sent(
    message: SmsMessage,
    providerMessageId: string | null,
  ): Promise<void> {
    await this.messages.markSent(message.id, providerMessageId);
    if (message.bookingId) await this.reach.markReached(message.bookingId);
  }

  /** The service refused the message; a refusal of the whole account is reported to the connection first. */
  private async refused(
    message: SmsMessage,
    provider: SmsProviderKind,
    errorCode: SmsErrorCode,
  ): Promise<void> {
    const serviceError = smsServiceError(errorCode);
    if (serviceError)
      await this.connections.serviceFailed(
        message.locationId,
        provider,
        serviceError,
      );
    return this.fail(message, errorCode);
  }

  /** pg-boss gave up on the job outside the worker (an attempt cut off by a restart). */
  async abandon(messageId: string): Promise<void> {
    const message = await this.messages.find(messageId);
    if (!message || message.status !== SmsMessageStatus.QUEUED) return;
    const interrupted =
      message.attempts > 0 && message.errorCode !== SMS_ERROR_UNAVAILABLE;
    if (interrupted)
      await this.messages.finish(message.id, SmsMessageStatus.UNKNOWN, null);
    else await this.fail(message, SMS_ERROR_UNAVAILABLE);
  }

  /**
   * The message failed for good: `SmsMessageFailed` commits with the mark. A broken connection
   * or a service that refuses the whole account fails every queued message, so it is not told
   * per message: SMS_SERVICE_FAILED tells it once.
   */
  private async fail(message: SmsMessage, errorCode: string): Promise<void> {
    await this.messages.transaction(async (tx) => {
      const finished = await this.messages.finish(
        message.id,
        SmsMessageStatus.FAILED,
        errorCode,
        tx,
      );
      if (!finished) return;
      // A visit that is over has nothing more to tell.
      if (message.bookingId && message.kind !== SmsMessageKind.REVIEW_REQUEST)
        await this.reach.markNotReached(message.bookingId, tx);
      if (!isConnectionError(errorCode))
        await this.failures.publish(tx, message);
    });
  }

  /** The booking still is what the message says, and the visit has not started (a review request: is over). */
  private async stillWanted(message: SmsMessage): Promise<boolean> {
    if (
      MAILING_SCENARIO_KINDS.has(message.kind) ||
      message.kind === SmsMessageKind.MAILING_CAMPAIGN
    )
      return this.mailingStillWanted(message);
    if (
      message.kind === SmsMessageKind.TEST ||
      message.kind === SmsMessageKind.MAILING_TEST ||
      !message.bookingId
    )
      return true;
    const booking = await this.bookings.find(message.bookingId);
    if (!booking) return false;
    // A review request waiting for the morning: the visit is still completed and not reviewed.
    if (message.kind === SmsMessageKind.REVIEW_REQUEST)
      return (
        booking.status === BookingStatus.COMPLETED &&
        (await this.locations.reviewsEnabled(booking.locationId)) &&
        !(await this.reviews.findReviewedBookingIds([booking.id])).has(
          booking.id,
        )
      );
    return isStillTrue(booking, smsStatuses(message.kind), new Date());
  }

  /**
   * A mailing message goes only to a client who still takes mailings (docs/mailings-api.md,
   * section 0.2); a scenario message also not to one who has booked by now. A one-off mailing has
   * its own filter of future bookings, picked when it was sent.
   */
  private async mailingStillWanted(message: SmsMessage): Promise<boolean> {
    if (!message.clientId) return false;
    if (!(await this.mailings.clientTakesMailings(message.clientId)))
      return false;
    return (
      !MAILING_SCENARIO_KINDS.has(message.kind) ||
      !(await this.mailings.hasFutureBooking(message.clientId, new Date()))
    );
  }
}
