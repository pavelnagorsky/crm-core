import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsBookingsSummaryDto {
  @ApiProperty({ type: Number, description: 'All bookings that start in the period' })
  total: number;

  @ApiProperty({ type: Number })
  completed: number;

  @ApiProperty({ type: Number, description: 'Pending and confirmed' })
  upcoming: number;

  @ApiProperty({ type: Number })
  cancelled: number;

  @ApiProperty({ type: Number })
  noShow: number;

  @ApiProperty({ type: Number, description: 'Price of cancelled and no-show bookings' })
  lostRevenue: number;
}
