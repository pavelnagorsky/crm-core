import { Injectable } from '@nestjs/common';
import { Prisma, SmsMessage, SmsMessageKind } from '@prisma/client';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { SMS_MESSAGE_SUBJECT } from '../constants/client-notification-events.constants.js';
import { SmsMessageFailed } from '../events/client-notifications.events.js';

/** Tells the system that a client SMS failed for good, in the transaction that marks it. */
@Injectable()
export class SmsFailureService {
  constructor(private readonly events: DomainEventPublisher) {}

  async publish(
    tx: Prisma.TransactionClient,
    message: Pick<SmsMessage, 'id' | 'kind' | 'locationId' | 'bookingId'>,
  ): Promise<void> {
    // A test SMS is the staff's own check: they see its result on the screen.
    if (
      message.kind === SmsMessageKind.TEST ||
      message.kind === SmsMessageKind.MAILING_TEST
    )
      return;
    await this.events.publish(tx, SmsMessageFailed, {
      locationId: message.locationId,
      actor: SYSTEM_ACTOR,
      subject: { type: SMS_MESSAGE_SUBJECT, id: message.id },
      data: {
        smsMessageId: message.id,
        kind: message.kind,
        bookingId: message.bookingId,
      },
    });
  }
}
