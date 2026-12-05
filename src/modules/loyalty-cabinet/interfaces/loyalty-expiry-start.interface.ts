import { Prisma } from '@prisma/client';
import { LoyaltyAccountWithLocations } from '../../loyalty/interfaces/loyalty-account-with-locations.interface.js';

/** A term the job starts by the clock before the expiry (an abonement past its start deadline). */
export interface LoyaltyExpiryStart {
  /** Accounts that may be due, by the zones of the ACTIVE accounts of the type. */
  where(timezones: readonly string[], now: Date): Prisma.LoyaltyAccountWhereInput;
  /** Starts the locked account when it is due; true when it started. */
  run(tx: Prisma.TransactionClient, account: LoyaltyAccountWithLocations, now: Date): Promise<boolean>;
}
