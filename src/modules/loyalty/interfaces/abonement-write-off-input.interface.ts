import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** WRITE_OFF by hand: -N visits of a counter at its visit price. */
export interface AbonementWriteOffInput {
  accountId: string;
  /** Required with PER_SERVICE; SHARED takes its only counter. */
  counterId: string | null;
  visits: number;
  /** Visits of the counter held by bookings (`balance - reserved` is free). */
  reserved: number;
  reason: string;
  locationId: string | null;
  occurredAt: Date;
  /** The key of the request: a retry finds the line by it (`writeOffDone`). */
  idempotencyKey: string;
  actor: AuditActor;
}
