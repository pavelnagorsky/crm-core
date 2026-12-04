import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/**
 * When the clients get «Сертификат скоро истечёт» (14 days ahead): active certificates with a
 * balance sold by this location. One event per location and day. Actor SYSTEM.
 */
export const CertificatesExpiring = defineDomainEvent<{
  count: number;
  /** Sum of the balances, decimal string. */
  balance: string;
  currency: string;
  /** The latest expiry among them, location calendar day `YYYY-MM-DD`. */
  until: string;
}>('loyalty.certificates-expiring');
