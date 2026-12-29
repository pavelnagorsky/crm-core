import { ApiProperty } from '@nestjs/swagger';

export class DayBoardShiftDto {
  @ApiProperty({ type: String, example: '2026-12-07' })
  day: string;

  @ApiProperty({ type: String, example: '10:00' })
  from: string;

  @ApiProperty({ type: String, example: '19:00' })
  to: string;
}
