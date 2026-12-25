import { ApiProperty } from '@nestjs/swagger';
import { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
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

  /** `texts` by row id. */
  static fromPage(
    page: StaffNotificationPage,
    texts: ReadonlyMap<string, TelegramCardText>,
  ): StaffNotificationListDto {
    return {
      items: page.items.map((row) =>
        StaffNotificationDto.fromEntity(row, texts.get(row.id)!),
      ),
      nextCursor: page.nextCursor,
    };
  }
}
