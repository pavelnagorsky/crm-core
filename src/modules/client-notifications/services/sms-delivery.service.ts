import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BookingStatus,
  SmsConnectionStatus,
  SmsMessage,
  SmsMessageKind,
  SmsMessageStatus,
} from '@prisma/client';
import { INotificationsConfig } from '../../../config/interfaces/notifications-config.interface.js';
import { SmsErrorCode } from '../../../shared/sms/enums/sms-error-code.enum.js';
import { SmsGatewaySendStatus } from '../../../shared/sms/enums/sms-gateway-send-status.enum.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import {
  SMS_ERROR_AUTH_FAILED,
  SMS_ERROR_NO_SENDER,
  SMS_ERROR_UNAVAILABLE,
} from '../constants/sms-queue.constants.js';
import { SMS_REMINDED_STATUSES } from '../rules/sms-reminder.rules.js';
import { SmsJobContext } from '../interfaces/sms-job-context.interface.js';
import { SmsBookingReader } from './sms-booking-reader.service.js';
import { SmsLocationService } from './sms-location.service.js';
import { SmsMessageService } from './sms-message.service.js';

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
    // A job of an earlier round or a finished message does nothing.
    if (!message || message.status !== SmsMessageStatus.QUEUED) return;
    if (job.jobId && message.jobId !== job.jobId) return;
    // An earlier attempt took the message and stopped before its result: it may have gone out.
    if (message.attempts > 0 && message.errorCode !== SMS_ERROR_UNAVAILABLE)
      return this.messages.finish(message.id, SmsMessageStatus.UNKNOWN, null);

    const connection = await this.connections.active(message.locationId);
    if (!connection || connection.status !== SmsConnectionStatus.ACTIVE)
      return this.messages.finish(
        message.id,
        SmsMessageStatus.FAILED,
        SMS_ERROR_AUTH_FAILED,
      );
    if (!connection.sender)
      return this.messages.finish(
        message.id,
        SmsMessageStatus.FAILED,
        SMS_ERROR_NO_SENDER,
      );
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
      return this.messages.markSent(message.id, null);
    }

    const result = await connection.gateway.send({
      phone: message.phone,
      text: message.text,
      sender: connection.sender,
    });
    switch (result.status) {
      case SmsGatewaySendStatus.SENT:
        return this.messages.markSent(message.id, result.providerMessageId);
      case SmsGatewaySendStatus.UNKNOWN:
        this.logger.warn(
          `SMS fate unknown: messageId=${message.id} detail=${result.detail}`,
        );
        return this.messages.finish(message.id, SmsMessageStatus.UNKNOWN, null);
      case SmsGatewaySendStatus.REJECTED:
        this.logger.warn(
          `SMS rejected: messageId=${message.id} error=${result.error} detail=${result.detail}`,
        );
        if (result.error === SmsErrorCode.AUTH_FAILED)
          await this.connections.markAuthFailed(message.locationId);
        return this.messages.finish(
          message.id,
          SmsMessageStatus.FAILED,
          result.error ?? SmsErrorCode.OTHER,
        );
      case SmsGatewaySendStatus.RETRY:
        this.logger.warn(
          `SMS service unavailable: messageId=${message.id} lastAttempt=${job.lastAttempt} detail=${result.detail}`,
        );
        if (job.lastAttempt)
          return this.messages.finish(
            message.id,
            SmsMessageStatus.FAILED,
            SMS_ERROR_UNAVAILABLE,
          );
        await this.messages.markRetrying(message.id);
        throw new Error(`SMS service unavailable: ${result.detail}`);
    }
  }

  /** pg-boss gave up on the job outside the worker (an attempt cut off by a restart). */
  async abandon(messageId: string, jobId: string | null): Promise<void> {
    const message = await this.messages.find(messageId);
    if (
      !message ||
      message.status !== SmsMessageStatus.QUEUED ||
      message.jobId !== jobId
    )
      return;
    const interrupted =
      message.attempts > 0 && message.errorCode !== SMS_ERROR_UNAVAILABLE;
    await this.messages.finish(
      message.id,
      interrupted ? SmsMessageStatus.UNKNOWN : SmsMessageStatus.FAILED,
      interrupted ? null : SMS_ERROR_UNAVAILABLE,
    );
  }

  /** The booking still is what the message says, and the visit has not started (a review request: is over). */
  private async stillWanted(message: SmsMessage): Promise<boolean> {
    if (message.kind === SmsMessageKind.TEST || !message.bookingId) return true;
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
    if (booking.startAt <= new Date()) return false;
    switch (message.kind) {
      case SmsMessageKind.STAFF_CANCELLED:
        return booking.status === BookingStatus.CANCELLED;
      case SmsMessageKind.REMINDER:
        return SMS_REMINDED_STATUSES.includes(booking.status);
      default:
        return booking.status === BookingStatus.CONFIRMED;
    }
  }
}
