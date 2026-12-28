import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { SMS_TEMPLATE_MAX_LENGTH } from '../constants/sms-text.constants.js';

export class UpdateSmsEventNotificationDto {
  @ApiProperty({ type: Boolean })
  @IsBoolean()
  enabled: boolean;

  @ApiProperty({
    type: Boolean,
    required: false,
    description:
      'Absent: stays as it is. Ignored by an event without the switch',
  })
  @IsOptional()
  @IsBoolean()
  telegram?: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'With {variables}; null: the default text. SMS_TEXT_EMPTY, SMS_TEXT_UNKNOWN_VARIABLE, SMS_TEXT_TOO_LONG',
  })
  @IsOptional()
  @IsString()
  @MaxLength(SMS_TEMPLATE_MAX_LENGTH)
  text: string | null;
}
