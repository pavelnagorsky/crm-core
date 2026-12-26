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
import { QueueMailingSmsInput } from '../interfaces/queue-mailing-sms-input.interface.js';
import { ReadySmsConnection } from '../interfaces/ready-sms-connection.interface.js';
import { SmsSearchResult } from '../interfaces/sms-search-result.interface.js';
import { composeMailingSms } from '../rules/sms-mailing-compose.rules.js';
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
    const connection = await this.readyConnection(locationId);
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
    const message: SmsMessage = await this.messages.create({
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
    });
    return this.deliverNow(message);
  }

  /**
   * «Отправить себе» of a mailing (docs/mailings-api.md, section 3.8): the text as the client will
   * get it, to the phone of the staff member, at once. Its limit is the mailing module's.
   */
  async sendMailing(
    input: QueueMailingSmsInput,
  ): Promise<SmsSearchResult['items'][number]> {
    const connection = await this.readyConnection(input.locationId);
    const profile = await this.locations.profile(input.locationId);
    const message = await this.messages.create(
      composeMailingSms({
        input,
        salon: profile.salon,
        link: input.linkCode ? this.locations.mailingLink(input.linkCode) : '',
        provider: connection.provider,
        sender: connection.sender,
        sendAt: new Date(),
      }),
    );
    return this.deliverNow(message);
  }

  /** 409 SMS_NOT_READY unless the connection is ACTIVE with a sender name. */
  private async readyConnection(
    locationId: string,
  ): Promise<ReadySmsConnection> {
    const connection = await this.connections.active(locationId);
    if (
      !connection ||
      connection.status !== SmsConnectionStatus.ACTIVE ||
      !connection.sender
    )
      throw new AppException(ErrorCode.SMS_NOT_READY, HttpStatus.CONFLICT);
    return { ...connection, sender: connection.sender };
  }

  private async deliverNow(
    message: SmsMessage,
  ): Promise<SmsSearchResult['items'][number]> {
    await this.delivery.process(message.id, { lastAttempt: true });
    return (await this.messages.findWithBooking(message.id))!;
  }
}
