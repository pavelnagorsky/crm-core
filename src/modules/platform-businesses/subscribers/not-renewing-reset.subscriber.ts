import { Injectable } from '@nestjs/common';
import { SubscriptionPaymentPurpose } from '@prisma/client';
import {
  SubscriptionPaymentReceived,
  SubscriptionTrialExtended,
} from '../../billing/events/billing.events.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import type { DomainEventData } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { NOT_RENEWING_RESET_QUEUE } from '../constants/platform-businesses.constants.js';
import { PlatformBusinessProfilesService } from '../services/platform-business-profiles.service.js';

type PaymentReceived = DomainEventData<typeof SubscriptionPaymentReceived>;

/**
 * «Не продлевает» leaves by itself when the business pays for the plan or gets more days. Only a mark older than the
 * event is removed, so a repeated or late event changes nothing.
 */
@Injectable()
@DomainEventSubscriber(NOT_RENEWING_RESET_QUEUE)
export class NotRenewingResetSubscriber {
  constructor(private readonly profiles: PlatformBusinessProfilesService) {}

  /** Gifted days come with this event too. */
  @OnDomainEvent(SubscriptionPaymentReceived)
  async onPaymentReceived(
    message: DomainEventMessage<PaymentReceived>,
  ): Promise<void> {
    if (message.data.purpose === SubscriptionPaymentPurpose.PLAN)
      await this.reset(message);
  }

  @OnDomainEvent(SubscriptionTrialExtended)
  async onTrialExtended(message: DomainEventMessage): Promise<void> {
    await this.reset(message);
  }

  private async reset(message: DomainEventMessage): Promise<void> {
    if (message.brandId)
      await this.profiles.clearNotRenewingBefore(
        message.brandId,
        new Date(message.occurredAt),
      );
  }
}
