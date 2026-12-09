import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsKpiDto } from './analytics-kpi.dto.js';
import { LoyaltyRedeemedCountsDto } from './loyalty-redeemed-counts.dto.js';
import { LoyaltySoldCountDto } from './loyalty-sold-count.dto.js';

/** The four numbers on top of the loyalty tab; money of certificates and abonements together. */
export class LoyaltyTilesDto {
  @ApiProperty({ type: () => AnalyticsKpiDto, description: 'Sold, in money; no series.' })
  sold: AnalyticsKpiDto;

  @ApiProperty({ type: () => LoyaltySoldCountDto })
  soldCount: LoyaltySoldCountDto;

  @ApiProperty({ type: () => AnalyticsKpiDto, description: 'Redeemed, in money; no series.' })
  redeemed: AnalyticsKpiDto;

  @ApiProperty({ type: () => LoyaltyRedeemedCountsDto })
  redeemedCounts: LoyaltyRedeemedCountsDto;

  @ApiProperty({ type: () => AnalyticsKpiDto, description: 'Burnt in the period, in money; no series.' })
  expired: AnalyticsKpiDto;

  @ApiProperty({ type: () => AnalyticsKpiDto, description: 'Balance at the end of the period, in money; no series.' })
  closing: AnalyticsKpiDto;
}
