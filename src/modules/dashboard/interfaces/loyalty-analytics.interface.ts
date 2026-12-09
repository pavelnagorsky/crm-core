import { AbonementRedeemedHere } from '../../loyalty/interfaces/abonement-redeemed-here.interface.js';
import { CertificateMovement } from '../../loyalty/interfaces/certificate-movement.interface.js';
import { CertificateRedeemedHere } from '../../loyalty/interfaces/certificate-redeemed-here.interface.js';
import { PaymentMoneyTotals } from '../../payments/interfaces/payment-money-totals.interface.js';
import { LoyaltyAbonementsStatsDto } from '../dto/loyalty-abonements-stats.dto.js';
import { LoyaltyCertificatesStatsDto } from '../dto/loyalty-certificates-stats.dto.js';
import { LoyaltyTilesDto } from '../dto/loyalty-tiles.dto.js';
import { LoyaltyWeekDto } from '../dto/loyalty-week.dto.js';
import { ResolvedRange } from './resolved-range.interface.js';

/** The «Лояльность» block of the location analytics: certificates and abonements. */
export interface LoyaltyAnalytics {
  range: ResolvedRange;
  movement: {
    certificates: CertificateMovement;
    abonements: CertificateMovement;
    total: CertificateMovement;
  };
  redeemedHere: {
    certificate: CertificateRedeemedHere;
    abonement: AbonementRedeemedHere;
  };
  money: PaymentMoneyTotals;
  tiles: LoyaltyTilesDto;
  weekly: LoyaltyWeekDto[];
  certificates: LoyaltyCertificatesStatsDto;
  abonements: LoyaltyAbonementsStatsDto;
}
