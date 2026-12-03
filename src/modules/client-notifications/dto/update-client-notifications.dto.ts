import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDefined,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { SMS_TEMPLATE_MAX_LENGTH } from '../constants/sms-text.constants.js';
import { SMS_REMINDERS_MAX } from '../rules/sms-reminder.rules.js';
import { ClientEmailNotificationsDto } from './client-email-notifications.dto.js';
import { UpdateSmsEventNotificationsDto } from './update-sms-event-notifications.dto.js';
import { UpdateSmsReminderDto } from './update-sms-reminder.dto.js';

export class UpdateClientNotificationsDto {
  @ApiProperty({ type: () => ClientEmailNotificationsDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => ClientEmailNotificationsDto)
  email: ClientEmailNotificationsDto;

  @ApiProperty({
    type: () => UpdateSmsEventNotificationsDto,
    description: 'Switches may be saved without a connection; they act once one is set up',
  })
  @IsDefined()
  @ValidateNested()
  @Type(() => UpdateSmsEventNotificationsDto)
  sms: UpdateSmsEventNotificationsDto;

  @ApiProperty({
    type: () => UpdateSmsReminderDto,
    isArray: true,
    description:
      '0..3 in screen order; the same reminder twice is SMS_REMINDER_DUPLICATE',
  })
  @IsArray()
  @ArrayMaxSize(SMS_REMINDERS_MAX)
  @ValidateNested({ each: true })
  @Type(() => UpdateSmsReminderDto)
  reminders: UpdateSmsReminderDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Null: the default text',
  })
  @IsOptional()
  @IsString()
  @MaxLength(SMS_TEMPLATE_MAX_LENGTH)
  reminderText: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    required: false,
    description:
      'Text of the SMS with a link to a certificate (variables {salon} {amount} {validUntil} {code} {link}); null: the default text',
  })
  @IsOptional()
  @IsString()
  @MaxLength(SMS_TEMPLATE_MAX_LENGTH)
  certificateLinkText: string | null;
}
