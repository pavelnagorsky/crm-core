import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

/** A stock document, opened in the location of the row. */
export class StaffNotificationInventoryDocumentLinkDto {
  @ApiProperty({ enum: [StaffNotificationLinkType.INVENTORY_DOCUMENT] })
  type: StaffNotificationLinkType.INVENTORY_DOCUMENT;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({ type: String, format: 'uuid' })
  documentId: string;
}
