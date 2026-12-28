import { ApiProperty } from '@nestjs/swagger';

export class PlatformActivityWeekDto {
  @ApiProperty({ type: String, format: 'date', description: 'The Monday' })
  weekStart: string;

  @ApiProperty()
  bookings: number;

  @ApiProperty({ description: 'Of the bookings: made by clients themselves' })
  online: number;

  @ApiProperty({ description: 'Sales without a visit' })
  sales: number;
}
