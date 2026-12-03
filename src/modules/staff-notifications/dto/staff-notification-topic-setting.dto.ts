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

  @ApiProperty({ type: Boolean })
  email: boolean;
}
