import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

/** Abonements sold by the location that expire soon. */
export class StaffNotificationAbonementsLinkDto {
  @ApiProperty({ enum: [StaffNotificationLinkType.ABONEMENTS_EXPIRING] })
  type: StaffNotificationLinkType.ABONEMENTS_EXPIRING;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;
}
