import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationKind } from '@prisma/client';

/** CLIENT_WAITING: a client of the bot waits for a person of the salon. */
export class StaffNotificationClientWaitingDataDto {
  @ApiProperty({ enum: [StaffNotificationKind.CLIENT_WAITING] })
  kind: typeof StaffNotificationKind.CLIENT_WAITING;

  @ApiProperty({ type: String, format: 'uuid' })
  conversationId: string;

  @ApiProperty({
    type: String,
    description: 'As in Telegram, may be empty',
  })
  clientName: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The start of the last text; null: a photo without words',
  })
  messageText: string | null;

  @ApiProperty({
    type: Boolean,
    description: 'Nobody has answered for 15 working minutes',
  })
  isReminder: boolean;
}
