import { Reflector } from '@nestjs/core';
import { BookingStatus } from '@prisma/client';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import {
  BOOKING_STATE_EVENTS,
  BookingCreated,
  BookingRescheduled,
} from '../../bookings/events/booking.events.js';
import { ON_DOMAIN_EVENT } from '../../domain-events/constants/domain-events.constants.js';
import type { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { AbonementBookingEventsSubscriber } from './abonement-booking-events.subscriber.js';

const actor = { id: 'u1', name: 'Анна', role: AuditActorRole.OWNER };

function subscribedTypes(): string[] {
  const types = new Reflector().get<DomainEventType<unknown>[]>(
    ON_DOMAIN_EVENT,
    AbonementBookingEventsSubscriber.prototype.onBookingChanged,
  );
  return types.map(({ type }) => type);
}

describe('AbonementBookingEventsSubscriber', () => {
  it('listens to every booking event that changes a visit, creation and moves included', () => {
    const types = subscribedTypes();
    expect(types).toEqual(BOOKING_STATE_EVENTS.map(({ type }) => type));
    expect(types).toContain(BookingCreated.type);
    expect(types).toContain(BookingRescheduled.type);
  });

  it('syncs a visit created COMPLETED, so its abonement visit is written off', async () => {
    const visits = { syncBookingVisits: vi.fn() };
    const subscriber = new AbonementBookingEventsSubscriber(visits as never);
    await subscriber.onBookingChanged({
      id: 'e1',
      type: BookingCreated.type,
      version: BookingCreated.version,
      occurredAt: '2026-12-05T10:00:00.000Z',
      brandId: 'brand',
      locationId: 'l1',
      actor,
      subject: null,
      data: { bookingId: 'b1', status: BookingStatus.COMPLETED },
    } as never);
    expect(visits.syncBookingVisits).toHaveBeenCalledExactlyOnceWith(
      'b1',
      actor,
    );
  });
});
