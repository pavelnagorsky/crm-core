import { ApiProperty } from '@nestjs/swagger';
import { DayBoardShiftDto } from './day-board-shift.dto.js';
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

  @ApiProperty({
    type: () => DayBoardShiftDto,
    nullable: true,
    description:
      'With booking.own and no shift this day: the next one within two weeks',
  })
  nextShift: DayBoardShiftDto | null;
}
