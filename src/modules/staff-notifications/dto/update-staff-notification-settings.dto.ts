import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationScope } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  ValidateNested,
} from 'class-validator';
import { STAFF_NOTIFICATION_TOPICS } from '../constants/staff-notification-topics.constants.js';
import { UpdateStaffNotificationTopicDto } from './update-staff-notification-topic.dto.js';

export class UpdateStaffNotificationSettingsDto {
  @ApiProperty({
    enum: StaffNotificationScope,
    enumName: 'StaffNotificationScope',
    description:
      'ALL needs booking read, else STAFF_NOTIFICATION_SCOPE_FORBIDDEN',
  })
  @IsEnum(StaffNotificationScope)
  scope: StaffNotificationScope;

  @ApiProperty({
    type: () => UpdateStaffNotificationTopicDto,
    isArray: true,
    description:
      'Any of the topics of the settings, each once; topics the user cannot get and topics left out keep their saved values',
  })
  @IsArray()
  @ArrayMaxSize(STAFF_NOTIFICATION_TOPICS.length)
  @ArrayUnique((row: UpdateStaffNotificationTopicDto) => row.topic)
  @ValidateNested({ each: true })
  @Type(() => UpdateStaffNotificationTopicDto)
  topics: UpdateStaffNotificationTopicDto[];
}
