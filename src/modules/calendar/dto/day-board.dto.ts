import { ApiProperty } from '@nestjs/swagger';
import { DayBoardStaffDto } from './day-board-staff.dto.js';

export class DayBoardDto {
  @ApiProperty({ type: String, example: '2026-12-05' })
  day: string;

  @ApiProperty({
    type: () => DayBoardStaffDto,
    isArray: true,
    description:
      'People first, then rooms and tables. With booking.own only the caller',
  })
  staff: DayBoardStaffDto[];
}
