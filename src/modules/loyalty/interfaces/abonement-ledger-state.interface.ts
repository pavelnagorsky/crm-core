import { Prisma } from '@prisma/client';
import { LoyaltyAccountStatus } from '../enums/loyalty-account-status.enum.js';
import { AbonementCounterState } from './abonement-counter-state.interface.js';

/** What the journal rules need of an abonement: visits on the account and its counters, and the money left. */
export interface AbonementLedgerState {
  status: LoyaltyAccountStatus;
  /** Visits left on the account: the sum of the counter balances. */
  balance: Prisma.Decimal;
  /** Money left on the account: the sum of `value` of its journal lines. */
  value: Prisma.Decimal;
  counters: AbonementCounterState[];
}
