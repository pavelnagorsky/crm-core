import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationTopic } from '@prisma/client';
import { IsBoolean, IsEnum } from 'class-validator';

export class UpdateStaffNotificationTopicDto {
  @ApiProperty({
    enum: StaffNotificationTopic,
    enumName: 'StaffNotificationTopic',
  })
  @IsEnum(StaffNotificationTopic)
  topic: StaffNotificationTopic;

  @ApiProperty({ type: Boolean })
  @IsBoolean()
  inApp: boolean;

  @ApiProperty({ type: Boolean })
  @IsBoolean()
  email: boolean;
}
