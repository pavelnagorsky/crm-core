import { Prisma, ProviderTransaction } from '@prisma/client';

export interface RefundableMoney {
  /** Null: it did not come through a provider. */
  transaction: ProviderTransaction | null;
  /** Returned by us or past us, the disputed too. */
  refunded: Prisma.Decimal;
  /** What may still be returned: without a refund that is on its way. */
  rest: Prisma.Decimal;
}
