import { ApiProperty } from '@nestjs/swagger';
import { SmsReminderKind } from '@prisma/client';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsOptional,
  ValidateIf,
} from 'class-validator';
import {
  SMS_REMINDER_DAYS,
  SMS_REMINDER_HOURS,
  SMS_REMINDER_TIMES,
} from '../rules/sms-reminder.rules.js';

export class UpdateSmsReminderDto {
  @ApiProperty({ type: Boolean })
  @IsBoolean()
  enabled: boolean;

  @ApiProperty({
    type: Boolean,
    required: false,
    description:
      'Absent: stays as the same reminder has it, false for a new one',
  })
  @IsOptional()
  @IsBoolean()
  telegram?: boolean;

  @ApiProperty({ enum: SmsReminderKind, enumName: 'SmsReminderKind' })
  @IsEnum(SmsReminderKind)
  kind: SmsReminderKind;

  @ApiProperty({
    type: Number,
    required: false,
    enum: SMS_REMINDER_DAYS,
    description: 'DAYS_AT_TIME only',
  })
  @ValidateIf(
    (o: UpdateSmsReminderDto) => o.kind === SmsReminderKind.DAYS_AT_TIME,
  )
  @IsIn(SMS_REMINDER_DAYS)
  days?: number;

  @ApiProperty({
    type: String,
    required: false,
    example: '12:00',
    description: 'DAYS_AT_TIME only: "HH:MM" location time, every 30 minutes',
  })
  @ValidateIf(
    (o: UpdateSmsReminderDto) => o.kind === SmsReminderKind.DAYS_AT_TIME,
  )
  @IsIn(SMS_REMINDER_TIMES)
  time?: string;

  @ApiProperty({
    type: Number,
    required: false,
    enum: SMS_REMINDER_HOURS,
    description: 'HOURS_BEFORE only',
  })
  @ValidateIf(
    (o: UpdateSmsReminderDto) => o.kind === SmsReminderKind.HOURS_BEFORE,
  )
  @IsIn(SMS_REMINDER_HOURS)
  hours?: number;
}
