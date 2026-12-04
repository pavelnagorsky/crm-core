import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

/** Certificates sold by the location that expire soon. */
export class StaffNotificationCertificatesLinkDto {
  @ApiProperty({ enum: [StaffNotificationLinkType.CERTIFICATES_EXPIRING] })
  type: StaffNotificationLinkType.CERTIFICATES_EXPIRING;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;
}
