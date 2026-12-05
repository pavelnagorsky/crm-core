import { defineDomainEvent } from '../../domain-events/define-domain-event.js';
import { OrderEventData } from '../interfaces/order-event-data.interface.js';

/**
 * Facts of an order (a sale, or the order of a visit). Published in the transaction of the change.
 * Subject: `ORDER`. Money moves have their own events in `payments/events`.
 */

export const OrderCreated = defineDomainEvent<OrderEventData>('order.created');

/** Lines or the promo code of a draft changed, products added to a visit. */
export const OrderUpdated = defineDomainEvent<OrderEventData>('order.updated');

export const OrderDeleted = defineDomainEvent<OrderEventData>('order.deleted');

export const OrderVoided = defineDomainEvent<OrderEventData>('order.voided');

/**
 * Lines sold: draft products confirmed (stock written off), or a sale created confirmed with its
 * products, certificates and abonements. The payroll subscriber pays the sellers.
 */
export const OrderItemsConfirmed = defineDomainEvent<OrderEventData>(
  'order.items-confirmed',
);

/** Product lines returned by the client: one event per return, with its history entry. */
export const OrderItemsReturned = defineDomainEvent<OrderEventData>(
  'order.items-returned',
);
