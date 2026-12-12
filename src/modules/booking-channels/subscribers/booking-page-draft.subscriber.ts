import { Injectable } from '@nestjs/common';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { LocationCreated } from '../../location/events/location.events.js';
import { BOOKING_PAGE_DRAFT_QUEUE } from '../constants/booking-page-draft.constants.js';
import { BookingPagesService } from '../services/booking-pages.service.js';

/**
 * A new location gets a draft booking page, so the launch screen has a page to finish and
 * publish (docs/onboarding-plan.md). A repeated event finds the page and does nothing.
 */
@Injectable()
@DomainEventSubscriber(BOOKING_PAGE_DRAFT_QUEUE)
export class BookingPageDraftSubscriber {
  constructor(private readonly pages: BookingPagesService) {}

  @OnDomainEvent(LocationCreated)
  async onLocationCreated(
    event: DomainEventMessage<{ locationId: string }>,
  ): Promise<void> {
    await this.pages.createDraft(event.data.locationId, {
      name: 'Система',
      role: AuditActorRole.SYSTEM,
    });
  }
}
