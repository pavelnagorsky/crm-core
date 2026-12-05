import { Location } from '@prisma/client';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { OrderWithItems } from './order-with-items.interface.js';

/** One confirmed fixed-price line of a sale to turn into its loyalty account. */
export interface FixedPriceLineIssue<TTerms> {
  order: OrderWithItems;
  location: Pick<Location, 'id' | 'brandId' | 'timezone'>;
  terms: TTerms;
  orderItemId: string;
  sellerStaffId: string | null;
  actor: AuditActor;
}
