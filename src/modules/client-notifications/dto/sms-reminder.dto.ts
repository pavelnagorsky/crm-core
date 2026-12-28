import { ApiProperty } from '@nestjs/swagger';
import { LocationSmsReminder, SmsReminderKind } from '@prisma/client';

export class SmsReminderDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: Number, description: '1..3, screen order' })
  position: number;

  @ApiProperty({ type: Boolean, description: 'By SMS' })
  enabled: boolean;

  @ApiProperty({
    type: Boolean,
    description: 'By the bot of the salon, in place of the SMS',
  })
  telegram: boolean;

  @ApiProperty({ enum: SmsReminderKind, enumName: 'SmsReminderKind' })
  kind: SmsReminderKind;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'DAYS_AT_TIME: 1..3',
  })
  days: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '12:00',
    description: 'DAYS_AT_TIME: location time, every 30 minutes',
  })
  time: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'HOURS_BEFORE: 1, 2, 3, 6 or 12',
  })
  hours: number | null;

  static fromEntity(this: void, reminder: LocationSmsReminder): SmsReminderDto {
    return {
      id: reminder.id,
      position: reminder.position,
      enabled: reminder.enabled,
      telegram: reminder.telegram,
      kind: reminder.kind,
      days: reminder.days,
      time: reminder.time,
      hours: reminder.hours,
    };
  }
}
