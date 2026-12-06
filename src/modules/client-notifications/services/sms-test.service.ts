import { HttpStatus, Injectable } from '@nestjs/common';
import {
  SmsConnectionStatus,
  SmsMessage,
  SmsMessageKind,
} from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import { SMS_TEST_TEXT } from '../constants/sms-default-texts.js';
import {
  SMS_TEST_LIMIT,
  SMS_TEST_WINDOW_MS,
} from '../constants/sms-queue.constants.js';
import { SmsSearchResult } from '../interfaces/sms-search-result.interface.js';
import { renderSmsText } from '../rules/sms-text.rules.js';
import { SmsDeliveryService } from './sms-delivery.service.js';
import { SmsLocationService } from './sms-location.service.js';
import { SmsMessageService } from './sms-message.service.js';

/** A staff member sends a test SMS to their own phone: at any hour, at once, no retries. */
@Injectable()
export class SmsTestService {
  constructor(
    private readonly connections: SmsConnectionFacade,
    private readonly locations: SmsLocationService,
    private readonly messages: SmsMessageService,
    private readonly delivery: SmsDeliveryService,
  ) {}

  async send(
    locationId: string,
    phone: string,
  ): Promise<SmsSearchResult['items'][number]> {
    const connection = await this.connections.active(locationId);
    if (
      !connection ||
      connection.status !== SmsConnectionStatus.ACTIVE ||
      !connection.sender
    )
      throw new AppException(ErrorCode.SMS_NOT_READY, HttpStatus.CONFLICT);
    const sent = await this.messages.countTests(
      locationId,
      new Date(Date.now() - SMS_TEST_WINDOW_MS),
    );
    if (sent >= SMS_TEST_LIMIT)
      throw new AppException(
        ErrorCode.SMS_TEST_LIMIT,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const profile = await this.locations.profile(locationId);
    const message: SmsMessage = await this.messages.create(
      {
        locationId,
        bookingId: null,
        phone,
        clientName: null,
        kind: SmsMessageKind.TEST,
        reminderKey: null,
        text: renderSmsText(SMS_TEST_TEXT, {
          salon: profile.salon,
          date: '',
          time: '',
          clientName: '',
          staff: '',
          address: profile.address,
          locationPhone: profile.locationPhone,
          link: '',
        }),
        provider: connection.provider,
        sender: connection.sender,
        sendAt: new Date(),
      },
      null,
    );
    await this.delivery.process(message.id, { jobId: null, lastAttempt: true });
    return (await this.messages.findWithBooking(message.id))!;
  }
}
