import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

/** The calendar of the location on a day. */
export class StaffNotificationCalendarDayLinkDto {
  @ApiProperty({ enum: [StaffNotificationLinkType.CALENDAR_DAY] })
  type: StaffNotificationLinkType.CALENDAR_DAY;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-12-04',
    description: 'Location calendar day',
  })
  day: string;
}
