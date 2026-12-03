import { ApiProperty } from '@nestjs/swagger';
import { CertificateAnalytics } from '../interfaces/certificate-analytics.interface.js';
import { CertificateMovementDto } from './certificate-movement.dto.js';
import { CertificateRedeemedHereDto } from './certificate-redeemed-here.dto.js';
import { FinanceMoneyDto } from './finance-money.dto.js';
import { WidgetPeriodDto } from './widget-period.dto.js';

export class CertificateAnalyticsDto {
  @ApiProperty({ type: () => WidgetPeriodDto })
  period: WidgetPeriodDto;

  @ApiProperty({ type: String, example: 'BYN' })
  currency: string;

  @ApiProperty({
    type: () => CertificateMovementDto,
    description:
      'Certificates sold at this location, wherever they were redeemed. Every line counts by its occurredAt; a sale voided as a whole is in no column.',
  })
  movement: CertificateMovementDto;

  @ApiProperty({ type: () => CertificateRedeemedHereDto })
  redeemedHere: CertificateRedeemedHereDto;

  @ApiProperty({
    type: () => FinanceMoneyDto,
    description: 'Net cash and card of the location in the period.',
  })
  money: FinanceMoneyDto;

  static fromAnalytics(
    analytics: CertificateAnalytics,
  ): CertificateAnalyticsDto {
    const { range } = analytics;
    return Object.assign(new CertificateAnalyticsDto(), {
      period: { from: range.from.toISOString(), to: range.to.toISOString() },
      currency: range.currency,
      movement: CertificateMovementDto.fromMovement(analytics.movement),
      redeemedHere: CertificateRedeemedHereDto.fromRedeemed(
        analytics.redeemedHere,
      ),
      money: FinanceMoneyDto.fromTotals(analytics.money),
    });
  }
}
