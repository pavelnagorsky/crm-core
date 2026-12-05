import { LoyaltyAccountStatus } from '@prisma/client';

/** The abonement an ABONEMENT order line sold, as the sale shows it. */
export interface SoldAbonement {
  id: string;
  serialNumber: number;
  /** Snapshot of the template name. */
  name: string;
  /** VOIDED: returned («Вернуть») or voided with the sale. */
  status: LoyaltyAccountStatus;
}
