import {
  OrderCreated,
  OrderDeleted,
  OrderItemsConfirmed,
  OrderItemsReturned,
  OrderUpdated,
  OrderVoided,
} from '../../orders/events/order.events.js';

export const CLIENT_ACTIVITY_EVENTS_QUEUE = 'clients.activity';

/** The order events that change what a client spent. */
export const CLIENT_ACTIVITY_ORDER_EVENTS = [
  OrderCreated,
  OrderUpdated,
  OrderDeleted,
  OrderVoided,
  OrderItemsConfirmed,
  OrderItemsReturned,
] as const;

/** Clients recomputed in one transaction by the nightly reconciliation and the backfill. */
export const CLIENT_ACTIVITY_SYNC_BATCH = 25;
