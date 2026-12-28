import { Injectable } from '@nestjs/common';
import { BrandUpdated } from '../../brand/events/brand.events.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { CLIENT_BOT_BRAND_QUEUE } from '../constants/client-bot-queue.constants.js';
import { ClientBotSettingsService } from '../services/client-bot-settings.service.js';

/** The name and the logo of the business have changed: its bots follow. Reads the current ones, so a repeat is harmless. */
@Injectable()
@DomainEventSubscriber(CLIENT_BOT_BRAND_QUEUE)
export class ClientBotBrandSubscriber {
  constructor(private readonly settings: ClientBotSettingsService) {}

  @OnDomainEvent(BrandUpdated)
  async onBrandUpdated(
    event: DomainEventMessage<{ brandId: string }>,
  ): Promise<void> {
    await this.settings.redraw(event.data.brandId);
  }
}
