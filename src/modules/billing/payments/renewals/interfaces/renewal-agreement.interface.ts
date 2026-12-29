import { Prisma } from '@prisma/client';

/** An owner has pressed a button that says how much and when we charge next. */
export interface RenewalAgreement {
  userId: string;
  ip: string;
  consentVersion: string;
  /** What the next charge will be. */
  amount: Prisma.Decimal;
}
