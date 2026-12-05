import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/**
 * Events of sold abonements (docs/loyalty-stage3-api.md, section 12). Subject:
 * `LOYALTY_ACCOUNT`; brand of the abonement. Calendar days are `YYYY-MM-DD`. Template and
 * settings events live with the templates in the loyalty module (`loyalty.events.ts`).
 */

/** The term started: at the sale, on the first visit or at the start deadline. No audit entry. */
export const AbonementStarted = defineDomainEvent<{
  accountId: string;
  validFrom: string;
  validUntil: string;
  reason: 'SALE' | 'FIRST_VISIT' | 'DEADLINE';
}>('loyalty.abonement-started');

/**
 * Visits left the abonement or came back: VISIT, VISIT_REVERSAL, WRITE_OFF. `visits` is signed
 * (-1 for a visit, +1 for its reversal), `balance` is what the counter has after it. The retention
 * module takes «1 visit left» from here.
 */
export const AbonementVisitWrittenOff = defineDomainEvent<{
  accountId: string;
  counterId: string;
  visits: number;
  balance: number;
  bookingId: string | null;
  /** WRITE_OFF: the key of the request, a retry with it does not write off again. */
  idempotencyKey?: string | null;
}>('loyalty.abonement-visit-written-off');

/** A freeze was added or ended early; `validUntil` is the last day after it. */
export const AbonementFrozen = defineDomainEvent<{
  accountId: string;
  freezeId: string;
  startDate: string;
  endDate: string;
  validUntil: string;
}>('loyalty.abonement-frozen');

/** Handed over to another client of the brand. */
export const AbonementClientChanged = defineDomainEvent<{
  accountId: string;
  fromClientId: string;
  toClientId: string;
}>('loyalty.abonement-client-changed');

/** The last day moved later. */
export const AbonementExtended = defineDomainEvent<{
  accountId: string;
  validUntilFrom: string;
  validUntilTo: string;
}>('loyalty.abonement-extended');

/** «Вернуть»: closed with money back, decimal with two digits. */
export const AbonementRefunded = defineDomainEvent<{
  accountId: string;
  refundAmount: string;
}>('loyalty.abonement-refunded');

/** The term ended with visits left: they burnt. Actor SYSTEM. */
export const AbonementExpired = defineDomainEvent<{
  accountId: string;
  visits: number;
}>('loyalty.abonement-expired');

/** Reminder to the client: the term ends soon with visits left. No audit entry. */
export const AbonementExpiring = defineDomainEvent<{
  accountId: string;
  visits: number;
  validUntil: string;
}>('loyalty.abonement-expiring');

/** Daily summary for staff of a brand: abonements ending by `until`. No audit entry. */
export const AbonementsExpiring = defineDomainEvent<{
  count: number;
  visits: number;
  until: string;
}>('loyalty.abonements-expiring');
