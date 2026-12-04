import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

/** The subscription of the brand of the row. */
export class StaffNotificationBillingLinkDto {
  @ApiProperty({ enum: [StaffNotificationLinkType.BILLING] })
  type: StaffNotificationLinkType.BILLING;
}
