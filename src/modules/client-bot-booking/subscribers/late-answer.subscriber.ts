import { Injectable } from '@nestjs/common';
import { BookingLateAnswered } from '../../booking-lateness/events/booking-lateness.events.js';
import { ClientBotMessages } from '../../client-bot/services/client-bot-messages.service.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import type { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import {
  LATE_ANSWER_MS,
  LATE_ANSWER_QUEUE,
} from '../constants/client-bot-booking.constants.js';
import { salonWaitsScreen } from '../rules/late-screens.js';

/** «Ждём» of the team reaches the chat the client wrote from. A repeat of the event finds the message there. */
@Injectable()
@DomainEventSubscriber(LATE_ANSWER_QUEUE, { skipsHistory: true })
export class LateAnswerSubscriber {
  constructor(private readonly messages: ClientBotMessages) {}

  @OnDomainEvent(BookingLateAnswered)
  async onAnswered({
    id,
    occurredAt,
    data: { bookingId, chatId, minutes },
  }: DomainEventMessage<
    DomainEventData<typeof BookingLateAnswered>
  >): Promise<void> {
    if (!chatId) return;
    const draft = await this.messages.draftOf(chatId, {
      screen: salonWaitsScreen(minutes),
      bookingId,
    });
    await this.messages.send({
      ...draft,
      dedupeKey: `late:${id}`,
      expiresAt: new Date(Date.parse(occurredAt) + LATE_ANSWER_MS),
    });
  }
}
