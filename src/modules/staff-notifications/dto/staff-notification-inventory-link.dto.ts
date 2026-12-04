import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

/** The stock of the location filtered to low stock. */
export class StaffNotificationInventoryLinkDto {
  @ApiProperty({ enum: [StaffNotificationLinkType.INVENTORY_LOW_STOCK] })
  type: StaffNotificationLinkType.INVENTORY_LOW_STOCK;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;
}
