import { Injectable } from '@nestjs/common';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { ClientPersonMuted } from '../../client-bot-conversations/events/client-conversation.events.js';
import { CLIENT_BOT_MUTED_QUEUE } from '../constants/dialog-queue.constants.js';
import { DialogSessions } from '../services/dialog-sessions.service.js';

/** The salon does not pay for a dialogue with a person it has muted. A repeated event finds it returned. */
@Injectable()
@DomainEventSubscriber(CLIENT_BOT_MUTED_QUEUE)
export class PersonMutedSubscriber {
  constructor(private readonly dialogs: DialogSessions) {}

  @OnDomainEvent(ClientPersonMuted)
  async onMuted(event: DomainEventMessage<{ chatId: string }>): Promise<void> {
    if (event.brandId)
      await this.dialogs.giveBackMuted(
        event.brandId,
        event.data.chatId,
        new Date(event.occurredAt),
      );
  }
}
