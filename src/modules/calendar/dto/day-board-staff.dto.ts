import { ApiProperty } from '@nestjs/swagger';
import { StaffKind } from '@prisma/client';
import { DayBoardBookingDto } from './day-board-booking.dto.js';
import { DayBoardWindowDto } from './day-board-window.dto.js';

export class DayBoardStaffDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ enum: StaffKind, enumName: 'StaffKind' })
  kind: StaffKind;

  @ApiProperty({
    type: () => DayBoardWindowDto,
    nullable: true,
    description: 'Null: no shift that day',
  })
  shift: DayBoardWindowDto | null;

  @ApiProperty({ type: () => DayBoardBookingDto, isArray: true })
  bookings: DayBoardBookingDto[];

  @ApiProperty({
    type: () => DayBoardWindowDto,
    isArray: true,
    description:
      'The windows of `freeWindows` of the calendar load; today the first one starts at the current moment rounded up to 5 minutes',
  })
  free: DayBoardWindowDto[];
}
