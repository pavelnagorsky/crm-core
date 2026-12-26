import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationKind } from '@prisma/client';

/** CLIENT_BOT_NOTICE: the bot of the business for clients needs its owner. */
export class StaffNotificationClientBotDataDto {
  @ApiProperty({ enum: [StaffNotificationKind.CLIENT_BOT_NOTICE] })
  kind: typeof StaffNotificationKind.CLIENT_BOT_NOTICE;

  @ApiProperty({
    enum: ['BROKEN', 'OWNER_LOST'],
    description:
      'BROKEN: Telegram does not take its token; OWNER_LOST: its creator is no longer an owner',
  })
  trouble: 'BROKEN' | 'OWNER_LOST';
}
