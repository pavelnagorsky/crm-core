import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

/** «Бот в Telegram» of the brand of the notification. */
export class StaffNotificationClientBotLinkDto {
  @ApiProperty({ enum: [StaffNotificationLinkType.CLIENT_BOT] })
  type: StaffNotificationLinkType.CLIENT_BOT;
}
