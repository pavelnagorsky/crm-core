import { Prisma } from '@prisma/client';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';

/** What the journal rules need of an account. */
export interface LedgerAccountState {
  balance: Prisma.Decimal;
  status: LoyaltyAccountStatus;
}
