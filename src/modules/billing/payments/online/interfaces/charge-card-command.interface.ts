import { Prisma } from '@prisma/client';

export interface ChargeCardCommand {
  /** Ours, a uuid. The same one never takes the money twice. */
  operationId: string;
  savedCardRef: string;
  amount: Prisma.Decimal;
  currency: string;
  description: string;
  notifyUrl: string;
  /** The bank refused an earlier charge for the same: banks want to know. */
  afterDecline: boolean;
  /** Sent before with no known end: then a refusal of the request says nothing about the first try, it is UNKNOWN. */
  isRepeat: boolean;
}
