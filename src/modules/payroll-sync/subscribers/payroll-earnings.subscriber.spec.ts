import {
  PaymentRecorded,
  PaymentRefunded,
  PaymentReplaced,
  PaymentVoided,
} from '../../payments/events/payment.events.js';
import { CancelledBy } from '@prisma/client';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { BookingStatus } from '../../bookings/enums/booking-status.enum.js';
import { BOOKING_STATE_EVENTS } from '../../bookings/events/booking.events.js';
import { BookingEventsService } from '../../bookings/services/booking-events.service.js';
import { booking } from '../../bookings/testing/factories/booking.factory.js';
import {
  domainEventRoutesOf,
  routeDomainEvent,
} from '../../domain-events/domain-event-routes.js';
import { DomainEventRoutes } from '../../domain-events/interfaces/domain-event-routes.interface.js';
import { RecordingPublisher } from '../../domain-events/testing/recording-publisher.js';
import {
  GroupSessionCancelled,
  GroupSessionChanged,
} from '../../group-sessions/events/group-session.events.js';
import { AbonementRefunded } from '../../loyalty-abonements/events/abonement.events.js';
import { CertificateVoided } from '../../loyalty/events/loyalty.events.js';
import {
  OrderItemsConfirmed,
  OrderItemsReturned,
  OrderVoided,
} from '../../orders/events/order.events.js';
import { OrderEvents } from '../../orders/services/order-events.service.js';
import { PAYROLL_EARNINGS_QUEUE } from '../../payroll/constants/payroll-sync.constants.js';
import { PayrollEarningsSubscriber } from './payroll-earnings.subscriber.js';

const actor = { id: 'u1', name: 'Ольга', role: AuditActorRole.OWNER };
const NOTE = 'Ошибка администратора';

function setup() {
  const sync = {
    syncBooking: vi.fn(),
    syncGroupSession: vi.fn(),
    syncOrder: vi.fn(),
    syncLoyaltyAccount: vi.fn(),
  };
  const routes = domainEventRoutesOf(
    new PayrollEarningsSubscriber(sync as never),
  ) as DomainEventRoutes;
  const events = new RecordingPublisher();
  const locations = {
    getLocale: vi.fn().mockResolvedValue({ timezone: 'UTC', currency: 'BYN' }),
    getTerms: vi.fn().mockResolvedValue({ resource: {} }),
  };
  const bookingEvents = new BookingEventsService(
    events.publisher,
    locations as never,
  );
  const orderAudits = new OrderEvents(events.publisher);
  /** Hands every recorded event to the subscriber, as the relay would. */
  const deliver = async () => {
    for (const event of events.published)
      await routeDomainEvent(routes, {
        id: event.id,
        type: event.type,
        version: event.version,
        occurredAt: '2026-12-03T09:00:00.000Z',
        brandId: null,
        locationId: event.input.locationId ?? null,
        actor,
        subject: null,
        data: event.input.data,
      });
  };
  return { sync, routes, events, bookingEvents, orderAudits, deliver };
}

/**
 * Every path that used to call payroll directly publishes an event the payroll subscriber listens
 * to, with the manager's note (docs/refactoring-plan.md, Ф2).
 */
describe('Every path publishes an event payroll listens to', () => {
  it('listens on its own queue to every visit, sale and loyalty change that moves a commission', () => {
    const { routes } = setup();
    expect(routes.queue).toBe(PAYROLL_EARNINGS_QUEUE);
    expect([...routes.handlers.keys()].sort()).toEqual(
      [
        ...BOOKING_STATE_EVENTS,
        OrderItemsConfirmed,
        OrderItemsReturned,
        OrderVoided,
        CertificateVoided,
        AbonementRefunded,
        PaymentRecorded,
        PaymentReplaced,
        PaymentVoided,
        PaymentRefunded,
        GroupSessionChanged,
        GroupSessionCancelled,
      ]
        .map(({ type }) => type)
        .sort(),
    );
  });

  it('visit edit, status change, cancel and delete carry the note to the visit sync', async () => {
    const { sync, events, bookingEvents, deliver } = setup();
    const old = booking({ status: BookingStatus.COMPLETED });
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ version: 2 }]),
      booking: { findUniqueOrThrow: vi.fn().mockResolvedValue(old) },
    } as never;
    const moved = { ...old, startAt: new Date(old.startAt.getTime() + 3_600_000) };
    const repriced = {
      ...old,
      items: old.items.map((item) => ({ ...item, customPrice: item.listPrice.minus(10) })),
    };

    await bookingEvents.edited(tx, old, moved, actor, NOTE);
    await bookingEvents.edited(tx, old, repriced, actor, NOTE);
    await bookingEvents.statusChanged(
      tx,
      old,
      BookingStatus.CONFIRMED,
      actor,
      null,
      NOTE,
    );
    await bookingEvents.cancelled(tx, old, actor, CancelledBy.STAFF, null, [], NOTE);
    await bookingEvents.deleted(tx, old, actor, [], NOTE);
    await bookingEvents.statusChanged(
      tx,
      { ...old, status: BookingStatus.CONFIRMED },
      BookingStatus.COMPLETED,
      actor,
      null,
    );
    await deliver();

    expect(events.published).toHaveLength(6);
    expect(sync.syncBooking).toHaveBeenCalledTimes(6);
    for (const [bookingId, message] of sync.syncBooking.mock.calls.slice(0, 5)) {
      expect(bookingId).toBe(old.id);
      expect(message.data.payrollNote).toBe(NOTE);
    }
    expect(sync.syncBooking.mock.calls[5][1].data).not.toHaveProperty('payrollNote');
  });

  it('a participant syncs its group session; moved to another one - both', async () => {
    const { sync, events, bookingEvents, deliver } = setup();
    const old = booking({
      status: BookingStatus.COMPLETED,
      groupSessionId: 'session-1',
    });
    const moved = { ...old, groupSessionId: 'session-2' };
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ version: 2 }]),
      booking: { findUniqueOrThrow: vi.fn().mockResolvedValue(moved) },
    } as never;

    await bookingEvents.edited(tx, old, moved, actor, NOTE);
    await events.publisher.publish({} as never, GroupSessionCancelled, {
      locationId: null,
      actor,
      subject: null,
      data: { sessionId: 'session-3', after: {} as never, reason: null },
    });
    await deliver();

    expect(
      sync.syncGroupSession.mock.calls.map(([sessionId]) => sessionId),
    ).toEqual(['session-1', 'session-2', 'session-3']);
    expect(
      sync.syncGroupSession.mock.calls[0][1].data.payrollNote,
    ).toBe(NOTE);
  });

  it('sale, return and void reach the order sync with the note', async () => {
    const { sync, orderAudits, deliver } = setup();
    const order = { id: 'order-1', locationId: 'location-1', clientId: null };
    const record = (type: typeof OrderVoided, data = {}) =>
      orderAudits.publish({} as never, type, {
        order,
        actor,
        data,
        audit: {
          eventType: AuditEvent.ORDER_UPDATED,
          actionType: AuditActionType.ACTION,
          payload: {},
        },
      });

    await orderAudits.publish({} as never, OrderItemsConfirmed, { order, actor });
    await record(OrderItemsReturned, { payrollNote: NOTE });
    await record(OrderVoided, { payrollNote: NOTE });
    await deliver();

    expect(sync.syncOrder.mock.calls.map(([orderId, message]) => [
      orderId,
      message.type,
      message.data.payrollNote ?? null,
    ])).toEqual([
      ['order-1', OrderItemsConfirmed.type, null],
      ['order-1', OrderItemsReturned.type, NOTE],
      ['order-1', OrderVoided.type, NOTE],
    ]);
  });

  it('a voided certificate and a refunded abonement reach the sync of their sale', async () => {
    const { sync, events, deliver } = setup();

    await events.publisher.publish({} as never, CertificateVoided, {
      locationId: null,
      actor,
      subject: null,
      data: { accountId: 'certificate-1' },
    });
    await events.publisher.publish({} as never, AbonementRefunded, {
      locationId: null,
      actor,
      subject: null,
      data: { accountId: 'abonement-1', refundAmount: '50.00' },
    });
    await deliver();

    expect(sync.syncLoyaltyAccount.mock.calls.map(([accountId]) => accountId)).toEqual([
      'certificate-1',
      'abonement-1',
    ]);
  });
});
