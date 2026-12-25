import { ApiProperty } from '@nestjs/swagger';
import { AssistantAction } from '@prisma/client';
import { TelegramActionView } from '../../telegram/interfaces/telegram-action-view.interface.js';
import { StaffNotificationTextDto } from '../../staff-notifications/dto/staff-notification-text.dto.js';
import { actionView } from '../rules/action-view.js';

export class AssistantActionDto implements TelegramActionView {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ enum: ['waiting', 'expired', 'unclear', 'final'] })
  state: TelegramActionView['state'];

  @ApiProperty({ type: () => StaffNotificationTextDto })
  text: StaffNotificationTextDto;

  @ApiProperty({ type: String, nullable: true })
  notice: string | null;

  @ApiProperty({
    type: 'array',
    items: {
      type: 'object',
      properties: { label: { type: 'string' }, danger: { type: 'boolean' } },
      required: ['label', 'danger'],
    },
  })
  confirm: TelegramActionView['confirm'];

  @ApiProperty({
    type: 'object',
    nullable: true,
    properties: {
      label: { type: 'string' },
      request: { type: 'string', format: 'uuid' },
    },
    required: ['label', 'request'],
  })
  other: TelegramActionView['other'];

  @ApiProperty({ type: String })
  drop: string;

  static from(action: AssistantAction): AssistantActionDto {
    return Object.assign(
      new AssistantActionDto(),
      actionView(action, new Date()),
    );
  }
}
