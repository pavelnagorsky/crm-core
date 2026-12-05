import { LoyaltyAccountStatus } from '@prisma/client';
import { AbonementFreezePeriod } from './abonement-freeze-period.interface.js';

/** What decides which bookings an abonement still covers: its status, owner and freezes. */
export interface AbonementCoverageState {
  status: LoyaltyAccountStatus;
  clientId: string | null;
  freezes: AbonementFreezePeriod[];
}
