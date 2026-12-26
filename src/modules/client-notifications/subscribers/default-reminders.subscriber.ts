import { Injectable } from '@nestjs/common';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { LocationCreated } from '../../location/events/location.events.js';
import { CLIENT_DEFAULT_REMINDERS_QUEUE } from '../constants/client-notification-events.constants.js';
import { ClientNotificationSettingsService } from '../services/client-notification-settings.service.js';

/** A new location gets its first reminders. A repeated event finds them and does nothing. */
@Injectable()
@DomainEventSubscriber(CLIENT_DEFAULT_REMINDERS_QUEUE)
export class DefaultRemindersSubscriber {
  constructor(private readonly settings: ClientNotificationSettingsService) {}

  @OnDomainEvent(LocationCreated)
  async onLocationCreated(
    event: DomainEventMessage<{ locationId: string }>,
  ): Promise<void> {
    await this.settings.createDefaultReminders(event.data.locationId);
  }
}
