import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationUnread } from '../interfaces/staff-notification-unread.interface.js';
import { StaffNotificationUnreadItemDto } from './staff-notification-unread-item.dto.js';

export class StaffNotificationUnreadDto {
  @ApiProperty({
    type: () => StaffNotificationUnreadItemDto,
    isArray: true,
    description:
      'Locations without unread notifications (`total` 0) are absent',
  })
  items: StaffNotificationUnreadItemDto[];

  static fromItems(
    items: StaffNotificationUnread[],
  ): StaffNotificationUnreadDto {
    return {
      items: items.map(({ locationId, count, total }) => ({
        locationId,
        count,
        total,
      })),
    };
  }
}
