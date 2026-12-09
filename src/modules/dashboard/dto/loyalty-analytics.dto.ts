import { ApiProperty } from '@nestjs/swagger';
import { LoyaltyAnalytics } from '../interfaces/loyalty-analytics.interface.js';
import { CertificateRedeemedHereDto } from './certificate-redeemed-here.dto.js';
import { AbonementRedeemedHereDto } from './abonement-redeemed-here.dto.js';
import { FinanceMoneyDto } from './finance-money.dto.js';
import { LoyaltyMovementDto } from './loyalty-movement.dto.js';
import { LoyaltyMovementsDto } from './loyalty-movements.dto.js';
import { LoyaltyRedeemedHereDto } from './loyalty-redeemed-here.dto.js';
import { LoyaltyAbonementsStatsDto } from './loyalty-abonements-stats.dto.js';
import { LoyaltyCertificatesStatsDto } from './loyalty-certificates-stats.dto.js';
import { LoyaltyTilesDto } from './loyalty-tiles.dto.js';
import { LoyaltyWeekDto } from './loyalty-week.dto.js';
import { WidgetPeriodDto } from './widget-period.dto.js';

export class LoyaltyAnalyticsDto {
  @ApiProperty({ type: () => WidgetPeriodDto })
  period: WidgetPeriodDto;

  @ApiProperty({ type: String, example: 'BYN' })
  currency: string;

  @ApiProperty({
    type: () => LoyaltyMovementsDto,
    description:
      'Certificates and abonements sold at this location, wherever they were redeemed. Every line counts by its occurredAt; a sale voided as a whole is in no column.',
  })
  movement: LoyaltyMovementsDto;

  @ApiProperty({ type: () => LoyaltyRedeemedHereDto })
  redeemedHere: LoyaltyRedeemedHereDto;

  @ApiProperty({
    type: () => FinanceMoneyDto,
    description: 'Net cash and card of the location in the period.',
  })
  money: FinanceMoneyDto;

  @ApiProperty({ type: () => LoyaltyTilesDto })
  tiles: LoyaltyTilesDto;

  @ApiProperty({
    type: [LoyaltyWeekDto],
    description:
      'Sold and redeemed money per week of the location zone; the previous period is matched by index.',
  })
  weekly: LoyaltyWeekDto[];

  @ApiProperty({ type: () => LoyaltyCertificatesStatsDto })
  certificates: LoyaltyCertificatesStatsDto;

  @ApiProperty({ type: () => LoyaltyAbonementsStatsDto })
  abonements: LoyaltyAbonementsStatsDto;

  static fromAnalytics(analytics: LoyaltyAnalytics): LoyaltyAnalyticsDto {
    const { range } = analytics;
    return Object.assign(new LoyaltyAnalyticsDto(), {
      period: { from: range.from.toISOString(), to: range.to.toISOString() },
      currency: range.currency,
      movement: {
        certificates: LoyaltyMovementDto.fromMovement(
          analytics.movement.certificates,
        ),
        abonements: LoyaltyMovementDto.fromMovement(
          analytics.movement.abonements,
        ),
        total: LoyaltyMovementDto.fromMovement(analytics.movement.total),
      },
      redeemedHere: {
        certificate: CertificateRedeemedHereDto.fromRedeemed(
          analytics.redeemedHere.certificate,
        ),
        abonement: AbonementRedeemedHereDto.fromRedeemed(
          analytics.redeemedHere.abonement,
        ),
      },
      money: FinanceMoneyDto.fromTotals(analytics.money),
      tiles: analytics.tiles,
      weekly: analytics.weekly,
      certificates: analytics.certificates,
      abonements: analytics.abonements,
    });
  }
}
