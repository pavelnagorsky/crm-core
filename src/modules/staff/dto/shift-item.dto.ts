import { ApiProperty } from '@nestjs/swagger';
import { StaffShift } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';

export class ShiftItemDto {
  @ApiProperty({
    type: String,
    example: '2026-10-01',
    description: 'Date in YYYY-MM-DD format',
  })
  date: string;

  @ApiProperty({
    type: String,
    example: '09:00',
    description: 'Start time HH:mm in business timezone',
  })
  startTime: string;

  @ApiProperty({
    type: String,
    example: '18:00',
    description: 'End time HH:mm in business timezone; 24:00 is the end of the day',
  })
  endTime: string;

  static fromEntity(shift: StaffShift): ShiftItemDto {
    const dto = new ShiftItemDto();
    dto.date = shift.date.toISOString().slice(0, 10);
    dto.startTime = TimeUtils.minutesToHHmm(shift.startMinute);
    dto.endTime = TimeUtils.minutesToHHmm(shift.endMinute);
    return dto;
  }
}
