import { ApiProperty } from '@nestjs/swagger';

export class AnalyticsBookingsDayDto {
  @ApiProperty({ type: String, format: 'date-time', description: 'Inclusive' })
  from: string;

  @ApiProperty({ type: String, format: 'date-time', description: 'Exclusive' })
  to: string;

  @ApiProperty({ type: Number })
  completed: number;

  @ApiProperty({ type: Number, description: 'Pending and confirmed' })
  upcoming: number;

  @ApiProperty({ type: Number })
  cancelled: number;

  @ApiProperty({ type: Number })
  noShow: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'All bookings of the matching bucket of the previous period; null when the comparison is off',
  })
  previousTotal: number | null;
}
