import { ApiProperty } from '@nestjs/swagger';
import { RevenueSaleType } from '../enums/revenue-sale-type.enum.js';

export class AnalyticsRevenueKindDto {
  @ApiProperty({ enum: RevenueSaleType })
  kind: RevenueSaleType;

  @ApiProperty({ type: Number })
  amount: number;

  @ApiProperty({ type: Number, description: 'Share of total revenue, percent' })
  sharePct: number;
}
