import { ApiProperty } from '@nestjs/swagger';

export class AvailableDaysDto {
  @ApiProperty({
    type: String,
    isArray: true,
    example: ['2026-12-07', '2026-12-09'],
    description:
      'Local dates (YYYY-MM-DD in the location timezone) of the whole advance-booking window with at least one free slot for the selection, ascending. Today counts only after the minimum notice.',
  })
  days: string[];
}
