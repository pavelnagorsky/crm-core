import { defineDomainEvent } from '../../domain-events/define-domain-event.js';
import { PaymentEventData } from '../interfaces/payment-event-data.interface.js';

/**
 * Facts of the money journal of an order. Published by the payments facade in the transaction of
 * the journal write. Subject: `ORDER`. Actor: who took the money or fixed it.
 */

export const PaymentRecorded =
  defineDomainEvent<PaymentEventData>('payment.recorded');

/** A payment replaced by a new one. */
export const PaymentReplaced =
  defineDomainEvent<PaymentEventData>('payment.replaced');

export const PaymentVoided =
  defineDomainEvent<PaymentEventData>('payment.voided');

export const PaymentRefunded =
  defineDomainEvent<PaymentEventData>('payment.refunded');
