import { Injectable } from '@nestjs/common';
import { BillingFacade } from '../../billing/billing.facade.js';
import { SubscriptionNoticeDue } from '../../billing/events/billing.events.js';
import {
  ClientBotMessageFailed,
  ClientBotRetired,
} from '../../client-bot/events/client-bot.events.js';
import { ClientBotChats } from '../../client-bot/services/client-bot-chats.service.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import type { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { CONVERSATION_EVENTS_QUEUE } from '../constants/conversation-queue.constants.js';
import { STAFF_ANSWER_KIND } from '../constants/conversation.constants.js';
import { closed } from '../rules/conversation-rules.js';
import { ConversationStore } from '../services/conversation-store.service.js';
import { ConversationTimers } from '../services/conversation-timers.service.js';
import { StaffConversations } from '../services/staff-conversations.service.js';

/** What happens around the talks. A repeat of an event finds nothing left to change. */
@Injectable()
@DomainEventSubscriber(CONVERSATION_EVENTS_QUEUE, { skipsHistory: true })
export class ConversationEventsSubscriber {
  constructor(
    private readonly billing: BillingFacade,
    private readonly store: ConversationStore,
    private readonly chats: ClientBotChats,
    private readonly timers: ConversationTimers,
    private readonly staff: StaffConversations,
  ) {}

  /** The access of the business has ended: nobody answers its clients any more. */
  @OnDomainEvent(SubscriptionNoticeDue)
  async onNotice({ brandId }: DomainEventMessage<unknown>): Promise<void> {
    if (!brandId || !(await this.billing.isBrandBlocked(brandId))) return;
    for (const conversation of await this.store.openOfBrand(brandId)) {
      const chat = await this.chats.findById(conversation.chatId);
      if (chat) await this.timers.closeUnpaid(conversation, chat);
    }
  }

  /** The last words of the bot tell its people where to write now. */
  @OnDomainEvent(ClientBotRetired)
  async onRetired({
    data: { botId },
  }: DomainEventMessage<
    DomainEventData<typeof ClientBotRetired>
  >): Promise<void> {
    for (const { id } of await this.store.openOfBot(botId))
      await this.store.change(id, () => closed(new Date()));
  }

  @OnDomainEvent(ClientBotMessageFailed)
  async onMessageFailed({
    data: { kind, messageId },
  }: DomainEventMessage<
    DomainEventData<typeof ClientBotMessageFailed>
  >): Promise<void> {
    if (kind === STAFF_ANSWER_KIND) await this.staff.undelivered(messageId);
  }
}
