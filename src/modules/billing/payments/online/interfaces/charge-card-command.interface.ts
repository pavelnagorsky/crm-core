import { Prisma } from '@prisma/client';

export interface ChargeCardCommand {
  /** Ours, a uuid. The same one never takes the money twice. */
  operationId: string;
  savedCardRef: string;
  amount: Prisma.Decimal;
  currency: string;
  description: string;
  notifyUrl: string;
  /** A repeat after a refusal: banks want to know. */
  isRetry: boolean;
}
