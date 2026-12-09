import { Prisma } from '@prisma/client';
import { CertificateMovement } from '../../loyalty/interfaces/certificate-movement.interface.js';
import { LoyaltySalesStats } from '../../loyalty/interfaces/loyalty-sales-stats.interface.js';
import { LoyaltyWeekRow } from '../../loyalty/interfaces/loyalty-week-row.interface.js';
import { AbonementRedeemedHere } from '../../loyalty/interfaces/abonement-redeemed-here.interface.js';
import { CertificateRedeemedHere } from '../../loyalty/interfaces/certificate-redeemed-here.interface.js';
import { ResolvedRange } from './resolved-range.interface.js';

/** What the loyalty tab is built from: the period and, when compared, the previous one. */
export interface LoyaltyReportData {
  range: ResolvedRange;
  movement: CertificateMovement;
  /** Null when the comparison is off. */
  previousMovement: CertificateMovement | null;
  redeemedHere: {
    certificate: CertificateRedeemedHere;
    abonement: AbonementRedeemedHere;
  };
  /** Money paid by certificates and abonement visits at the location, the previous period; null when the comparison is off. */
  previousRedeemedMoney: Prisma.Decimal | null;
  stats: LoyaltySalesStats;
  weeks: LoyaltyWeekRow[];
  previousWeeks: LoyaltyWeekRow[] | null;
}
