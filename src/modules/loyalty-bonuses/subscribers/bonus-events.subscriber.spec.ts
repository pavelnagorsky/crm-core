import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { BOOKING_STATE_EVENTS } from '../../bookings/events/booking.events.js';
import { ClientReferralPending } from '../../clients/events/client.events.js';
import { domainEventRoutesOf, routeDomainEvent } from '../../domain-events/domain-event-routes.js';
import { DomainEventRoutes } from '../../domain-events/interfaces/domain-event-routes.interface.js';
import { AbonementRefunded } from '../../loyalty-abonements/events/abonement.events.js';
import { CertificateVoided } from '../../loyalty/events/loyalty.events.js';
import {
  OrderCreated,
  OrderDeleted,
  OrderItemsConfirmed,
  OrderItemsReturned,
  OrderUpdated,
  OrderVoided,
} from '../../orders/events/order.events.js';
import {
  PaymentRecorded,
  PaymentRefunded,
  PaymentReplaced,
  PaymentVoided,
} from '../../payments/events/payment.events.js';
import { LOYALTY_BONUSES_EVENTS_QUEUE } from '../constants/loyalty-bonuses.constants.js';
import { BonusProgramUpdated } from '../events/bonus.events.js';
import { BonusEventsSubscriber } from './bonus-events.subscriber.js';

const actor = { id: 'u1', name: 'Ольга', role: AuditActorRole.OWNER };

function setup() {
  const purchases = { sync: vi.fn(), syncSoldAccount: vi.fn(), syncFirstVisit: vi.fn() };
  const recount = { recount: vi.fn() };
  const routes = domainEventRoutesOf(
    new BonusEventsSubscriber(recount as never, purchases as never),
  ) as DomainEventRoutes;
  const deliver = (type: { type: string; version: number }, data: unknown, brandId: string | null = 'b1') =>
    routeDomainEvent(routes, {
      id: 'e1',
      type: type.type,
      version: type.version,
      occurredAt: '2026-12-13T09:00:00.000Z',
      brandId,
      locationId: 'l1',
      actor,
      subject: null,
      data,
    });
  return { purchases, recount, routes, deliver };
}

/** docs/loyalty-stage2-api.md, section 3: every path that changes a visit, sale or payment reaches the sync. */
describe('BonusEventsSubscriber', () => {
  it('listens on its queue to visits, orders, payments, certificate voids, abonement refunds and its program', () => {
    const { routes } = setup();
    expect(routes.queue).toBe(LOYALTY_BONUSES_EVENTS_QUEUE);
    expect([...routes.handlers.keys()].sort()).toEqual(
      [
        BonusProgramUpdated,
        ...BOOKING_STATE_EVENTS,
        OrderCreated,
        OrderUpdated,
        OrderDeleted,
        OrderVoided,
        OrderItemsConfirmed,
        OrderItemsReturned,
        PaymentRecorded,
        PaymentReplaced,
        PaymentVoided,
        PaymentRefunded,
        CertificateVoided,
        AbonementRefunded,
        ClientReferralPending,
      ]
        .map(({ type }) => type)
        .sort(),
    );
  });

  it('passes only the keys and the author to the sync', async () => {
    const { purchases, deliver } = setup();
    for (const type of BOOKING_STATE_EVENTS) await deliver(type, { bookingId: 'v1' });
    await deliver(OrderItemsReturned, { orderId: 'o1' });
    await deliver(PaymentRefunded, { orderId: 'o1', operationId: 'op1' });
    await deliver(AbonementRefunded, { accountId: 'a1', refundAmount: '50.00' });

    expect(purchases.sync).toHaveBeenCalledTimes(BOOKING_STATE_EVENTS.length + 2);
    expect(purchases.sync.mock.calls[0]).toEqual([
      { bookingId: 'v1' },
      { brandId: 'b1', actor, now: expect.any(Date) },
    ]);
    expect(purchases.sync.mock.calls.at(-1)?.[0]).toEqual({ orderId: 'o1' });
    expect(purchases.syncSoldAccount).toHaveBeenCalledExactlyOnceWith('a1', expect.objectContaining({ brandId: 'b1' }));
  });

  it('syncs the first completed visit of a client with a pending referral reward', async () => {
    const { purchases, deliver } = setup();
    await deliver(ClientReferralPending, { clientId: 'c1' });
    expect(purchases.syncFirstVisit).toHaveBeenCalledExactlyOnceWith('c1', expect.objectContaining({ brandId: 'b1' }));
  });

  it('skips an event without a brand', async () => {
    const { purchases, deliver } = setup();
    await deliver(OrderVoided, { orderId: 'o1' }, null);
    expect(purchases.sync).not.toHaveBeenCalled();
  });
});
