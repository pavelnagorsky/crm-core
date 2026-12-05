import { Prisma } from '@prisma/client';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** VISIT of a booking item paid by the abonement: -1 visit of its counter. */
export interface AbonementVisitInput {
  accountId: string;
  counterId: string;
  /** `abonementVisitPrice` of the item. */
  visitPrice: Prisma.Decimal;
  bookingId: string;
  bookingItemId: string;
  /** Location of the item. */
  locationId: string;
  /** Start of the visit. */
  occurredAt: Date;
  actor: AuditActor;
}
