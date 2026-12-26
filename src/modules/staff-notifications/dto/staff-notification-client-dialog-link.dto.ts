import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

/** A chat of the bot in «Диалоги». */
export class StaffNotificationClientDialogLinkDto {
  @ApiProperty({ enum: [StaffNotificationLinkType.CLIENT_DIALOG] })
  type: StaffNotificationLinkType.CLIENT_DIALOG;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({ type: String, format: 'uuid' })
  chatId: string;
}
