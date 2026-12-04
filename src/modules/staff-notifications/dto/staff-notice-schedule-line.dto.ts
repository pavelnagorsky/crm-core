import { ApiProperty } from '@nestjs/swagger';

/** A master whose schedule ends. */
export class StaffNoticeScheduleLineDto {
  @ApiProperty({ type: String, example: 'Ольга' })
  name: string;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-12-11',
    description: 'Location calendar day of the last shift',
  })
  lastShiftDay: string;
}
