import { Reflector } from '@nestjs/core';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import {
  BOOKING_STATE_EVENTS,
  BookingUpdated,
} from '../../bookings/events/booking.events.js';
import { ON_DOMAIN_EVENT } from '../../domain-events/constants/domain-events.constants.js';
import type { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { OrderDeleted } from '../../orders/events/order.events.js';
import { CLIENT_ACTIVITY_ORDER_EVENTS } from '../constants/client-activity.constants.js';
import { ClientActivitySubscriber } from './client-activity.subscriber.js';

const actor = { id: 'u1', name: 'Анна', role: AuditActorRole.OWNER };

function subscribedTypes(handler: keyof ClientActivitySubscriber): string[] {
  const types = new Reflector().get<DomainEventType<unknown>[]>(
    ON_DOMAIN_EVENT,
    ClientActivitySubscriber.prototype[handler],
  );
  return types.map(({ type }) => type);
}

function setup(current: { booking?: string | null; order?: string | null }) {
  const tx = { $executeRaw: vi.fn() };
  const db = {
    $transaction: vi.fn((work: (client: object) => unknown) => work(tx)),
    $executeRaw: vi.fn(),
  };
  const bookings = { clientOf: vi.fn().mockResolvedValue(current.booking ?? null) };
  const orders = { clientOf: vi.fn().mockResolvedValue(current.order ?? null) };
  const activity = { sync: vi.fn().mockResolvedValue([]) };
  const subscriber = new ClientActivitySubscriber(
    testDb(db),
    bookings as never,
    orders as never,
    activity as never,
  );
  return { subscriber, activity, tx };
}

function message<T>(type: DomainEventType<T>, data: T) {
  return {
    id: 'e1',
    type: type.type,
    version: type.version,
    occurredAt: '2026-12-08T10:00:00.000Z',
    brandId: 'brand-1',
    locationId: 'l1',
    actor,
    subject: null,
    data,
  } as never;
}

describe('ClientActivitySubscriber', () => {
  it('listens to every booking event that changes a visit', () => {
    expect(subscribedTypes('onBooking')).toEqual(
      BOOKING_STATE_EVENTS.map(({ type }) => type),
    );
  });

  it('listens to the six order events that change the money', () => {
    expect(subscribedTypes('onOrder')).toEqual(
      CLIENT_ACTIVITY_ORDER_EVENTS.map(({ type }) => type),
    );
    expect(CLIENT_ACTIVITY_ORDER_EVENTS).toHaveLength(6);
  });

  it('recounts the client a visit left and the client it moved to', async () => {
    const { subscriber, activity } = setup({ booking: 'client-new' });
    await subscriber.onBooking(
      message(BookingUpdated, {
        bookingId: 'b1',
        before: { clientId: 'client-old' },
        changed: [],
      } as never),
    );
    expect(activity.sync).toHaveBeenCalledExactlyOnceWith([
      'client-old',
      'client-new',
    ]);
  });

  it('recounts the client of a deleted draft sale from the event', async () => {
    const { subscriber, activity } = setup({ order: null });
    await subscriber.onOrder(
      message(OrderDeleted, { orderId: 'o1', clientId: 'client-1' }),
    );
    expect(activity.sync).toHaveBeenCalledExactlyOnceWith(['client-1', null]);
  });
});
