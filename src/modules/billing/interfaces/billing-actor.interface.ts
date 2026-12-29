import { BillingActorRole } from '@prisma/client';

export interface BillingActor {
  /** User id; null for SYSTEM, PROVIDER and PAYER. */
  id: string | null;
  role: BillingActorRole;
}
