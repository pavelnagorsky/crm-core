import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationTopic } from '@prisma/client';

export class StaffNotificationTopicSettingDto {
  @ApiProperty({
    enum: StaffNotificationTopic,
    enumName: 'StaffNotificationTopic',
  })
  topic: StaffNotificationTopic;

  @ApiProperty({ type: Boolean, description: 'The bell in the cabinet' })
  inApp: boolean;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description: 'Null: the topic has no email',
  })
  email: boolean | null;

  @ApiProperty({ type: Boolean, description: 'The Telegram bot of the team' })
  telegram: boolean;
}
