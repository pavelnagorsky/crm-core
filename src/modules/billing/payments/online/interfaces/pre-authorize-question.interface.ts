import { Prisma } from '@prisma/client';

/** «May I take this money?» */
export interface PreAuthorizeQuestion {
  operationId: string | null;
  uid: string;
  amount: Prisma.Decimal;
  currency: string;
  isTest: boolean;
}
