import { Injectable } from '@nestjs/common';
import { BOOKING_STATE_EVENTS } from '../../bookings/events/booking.events.js';
import {
  DomainEventSubscriber,
  OnDomainEvent,
} from '../../domain-events/decorators/on-domain-event.decorator.js';
import type { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { ABONEMENT_EVENTS_QUEUE } from '../constants/loyalty-abonements.constants.js';
import { AbonementVisitsService } from '../services/abonement-visits.service.js';

/**
 * Every booking event that changes a visit may write a visit off an abonement or bring it back
 * (docs/loyalty-stage3-api.md, section 6), a visit created COMPLETED included. Each one syncs the
 * whole booking: the sync is idempotent, so no inbox mark is needed and a redelivery or a late
 * event changes nothing.
 */
@Injectable()
@DomainEventSubscriber(ABONEMENT_EVENTS_QUEUE)
export class AbonementBookingEventsSubscriber {
  constructor(private readonly visits: AbonementVisitsService) {}

  @OnDomainEvent(...BOOKING_STATE_EVENTS)
  async onBookingChanged(
    event: DomainEventMessage<{ bookingId: string }>,
  ): Promise<void> {
    await this.visits.syncBookingVisits(event.data.bookingId, event.actor);
  }
}
