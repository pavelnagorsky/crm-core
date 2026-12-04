import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

/** The booking card. */
export class StaffNotificationBookingLinkDto {
  @ApiProperty({ enum: [StaffNotificationLinkType.BOOKING] })
  type: StaffNotificationLinkType.BOOKING;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({ type: String, format: 'uuid' })
  bookingId: string;
}
