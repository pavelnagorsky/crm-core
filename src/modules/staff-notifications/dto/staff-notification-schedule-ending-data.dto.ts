import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationKind } from '@prisma/client';
import { StaffNoticeScheduleLineDto } from './staff-notice-schedule-line.dto.js';

/** SCHEDULE_ENDING: masters whose last shift is 7 days ahead with nothing after it. */
export class StaffNotificationScheduleEndingDataDto {
  @ApiProperty({ enum: [StaffNotificationKind.SCHEDULE_ENDING] })
  kind: typeof StaffNotificationKind.SCHEDULE_ENDING;

  @ApiProperty({
    type: () => StaffNoticeScheduleLineDto,
    isArray: true,
    description: 'By the day, then by name',
  })
  staff: StaffNoticeScheduleLineDto[];

  @ApiProperty({
    type: Boolean,
    description: "The row is about the reader's own schedule only",
  })
  own: boolean;
}
