import { ApiProperty } from '@nestjs/swagger';

/** The salon line under the table. Visits and clients are not summed: a visit of two masters counts for both. */
export class AnalyticsStaffTotalsDto {
  @ApiProperty({ type: Number, description: 'The rows plus the revenue that belongs to no master' })
  revenue: number;

  @ApiProperty({ type: Number, nullable: true })
  revenueDeltaPct: number | null;

  @ApiProperty({ type: Number, description: 'Products without a seller and the loyalty adjustment' })
  withoutStaffRevenue: number;

  @ApiProperty({ type: Number, nullable: true })
  occupancyPct: number | null;

  @ApiProperty({ type: Number })
  cancelNoShowPct: number;
}
