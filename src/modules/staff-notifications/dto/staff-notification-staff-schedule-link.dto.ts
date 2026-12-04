import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

/** The schedule of a master, or the staff list of the location. */
export class StaffNotificationStaffScheduleLinkDto {
  @ApiProperty({ enum: [StaffNotificationLinkType.STAFF_SCHEDULE] })
  type: StaffNotificationLinkType.STAFF_SCHEDULE;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'The master when the row is about exactly one (always for an own row): the «График» tab of their card; null: the staff list',
  })
  staffId: string | null;
}
