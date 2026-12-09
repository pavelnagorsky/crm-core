import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsServiceRowDto {
  @ApiProperty({ type: String, format: 'uuid' })
  serviceId: string;

  @ApiProperty({ type: String })
  title: string;

  @ApiProperty({ type: String, nullable: true })
  categoryName: string | null;

  @ApiProperty({ type: Number, description: 'Completed visits with the service' })
  count: number;

  @ApiProperty({ type: Number })
  revenue: number;

  @ApiProperty({ type: Number })
  avgPrice: number;

  @ApiProperty({ type: Number, nullable: true, description: 'Revenue against the previous period; null without comparison' })
  deltaPct: number | null;

  @ApiProperty({ type: Number, description: 'Share of visits with a discount or a price lowered by hand, percent' })
  discountedPct: number;
}
