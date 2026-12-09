import { ApiProperty } from '@nestjs/swagger';

export class BookingSummaryNextDayDto {
  @ApiProperty({ type: String, format: 'date' })
  date: string;

  @ApiProperty({ type: Number })
  count: number;
}
