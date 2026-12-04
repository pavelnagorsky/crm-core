import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

/** Reviews of the location: a review without a booking. */
export class StaffNotificationReviewsLinkDto {
  @ApiProperty({ enum: [StaffNotificationLinkType.REVIEWS] })
  type: StaffNotificationLinkType.REVIEWS;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;
}
