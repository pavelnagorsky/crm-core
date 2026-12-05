import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** VISIT_REVERSAL of a booking item whose visit was written off: +1 visit with the money it took. */
export interface AbonementVisitReversalInput {
  accountId: string;
  bookingId: string;
  bookingItemId: string;
  locationId: string;
  occurredAt: Date;
  actor: AuditActor;
}
