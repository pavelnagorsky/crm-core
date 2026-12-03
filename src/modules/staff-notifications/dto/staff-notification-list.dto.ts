import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationPage } from '../interfaces/staff-notification-page.interface.js';
import { StaffNotificationDto } from './staff-notification.dto.js';

export class StaffNotificationListDto {
  @ApiProperty({ type: () => StaffNotificationDto, isArray: true })
  items: StaffNotificationDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Pass as `cursor` for the next page; null on the last one',
  })
  nextCursor: string | null;

  static fromPage(page: StaffNotificationPage): StaffNotificationListDto {
    return {
      items: page.items.map(StaffNotificationDto.fromEntity),
      nextCursor: page.nextCursor,
    };
  }
}
