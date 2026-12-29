import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import type { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { DomainEventInbox } from '../../domain-events/services/domain-event-inbox.service.js';
import { withSubjectLock } from '../../domain-events/with-subject-lock.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { LocationCreated, LocationDeleted } from '../../location/events/location.events.js';
import { CHANNEL_MEMBERSHIP_QUEUE } from '../constants/channel-membership.constants.js';
import { BookingPagesService } from '../services/booking-pages.service.js';
import { BookingWidgetsService } from '../services/booking-widgets.service.js';

const SYSTEM_ACTOR: AuditActor = { name: 'Система', role: AuditActorRole.SYSTEM };

/**
 * Keeps the locations of booking channels in step with the brand: a deleted location leaves every
 * page and widget, a new one joins the network page of its brand. Each channel is locked and synced
 * to the current state, so the order of events and a redelivery change nothing. Both handlers take
 * the location subject lock first: a creation and a deletion of one location run one after another,
 * so a created location never joins a page after its deletion was synced.
 */
@Injectable()
@DomainEventSubscriber(CHANNEL_MEMBERSHIP_QUEUE)
export class ChannelMembershipSubscriber {
  constructor(
    private readonly db: DatabaseService,
    private readonly inbox: DomainEventInbox,
    private readonly pages: BookingPagesService,
    private readonly widgets: BookingWidgetsService,
  ) {}

  @OnDomainEvent(LocationDeleted)
  async onLocationDeleted(event: DomainEventMessage<{ locationId: string }>): Promise<void> {
    await this.db.$transaction(async () => {
      if (!(await this.inbox.claim(event, CHANNEL_MEMBERSHIP_QUEUE))) return;
      await withSubjectLock({
        type: AuditEntity.LOCATION,
        id: event.data.locationId,
      });
      await this.pages.removeDeletedLocation(
        event.data.locationId,
        SYSTEM_ACTOR,
      );
      await this.widgets.removeDeletedLocation(
        event.data.locationId,
        SYSTEM_ACTOR,
      );
    });
    await this.pages.invalidatePublicList();
  }

  @OnDomainEvent(LocationCreated)
  async onLocationCreated(event: DomainEventMessage<{ locationId: string }>): Promise<void> {
    await this.db.$transaction(async () => {
      const { brandId } = event;
      if (
        !brandId ||
        !(await this.inbox.claim(event, CHANNEL_MEMBERSHIP_QUEUE))
      )
        return;
      await withSubjectLock({
        type: AuditEntity.LOCATION,
        id: event.data.locationId,
      });
      await this.pages.addCreatedLocation(
        event.data.locationId,
        brandId,
        SYSTEM_ACTOR,
      );
    });
    await this.pages.invalidatePublicList();
  }
}
