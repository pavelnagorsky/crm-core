import { ApiProperty } from '@nestjs/swagger';
import type { TelegramCardText } from '../../telegram/interfaces/telegram-card-text.interface.js';
import { StaffNotificationTextChangeDto } from './staff-notification-text-change.dto.js';

const TONES: TelegramCardText['tone'][] = ['good', 'wait', 'bad', 'check'];

/** Ready words of a notification: the bell and the Telegram bot show the same ones. */
export class StaffNotificationTextDto {
  @ApiProperty({
    enum: TONES,
    enumName: 'StaffNotificationTone',
    description:
      'good - fine, wait - needs attention, bad - cancelled or failed',
  })
  tone: TelegramCardText['tone'];

  @ApiProperty({ type: String, example: 'Новая запись' })
  title: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Анна К.',
    description: 'Who or what it is about',
  })
  subject: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Завтра, 4 декабря · 10:00-11:30',
    description:
      'In the location zone, as of the request; the stars of a review',
  })
  when: string | null;

  @ApiProperty({
    type: () => StaffNotificationTextChangeDto,
    isArray: true,
    description: 'What changed, line by line',
  })
  changes: StaffNotificationTextChangeDto[];

  @ApiProperty({
    type: String,
    isArray: true,
    example: ['Маникюр, мастер Ольга'],
  })
  lines: string[];

  @ApiProperty({ type: String, nullable: true, description: 'Client words' })
  quote: string | null;

  @ApiProperty({ type: String, nullable: true })
  place: string | null;
}
