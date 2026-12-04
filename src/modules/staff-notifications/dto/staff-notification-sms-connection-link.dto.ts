import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

/** The SMS connection of the location. */
export class StaffNotificationSmsConnectionLinkDto {
  @ApiProperty({ enum: [StaffNotificationLinkType.SMS_CONNECTION] })
  type: StaffNotificationLinkType.SMS_CONNECTION;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;
}
