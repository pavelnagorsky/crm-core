import { ApiProperty } from '@nestjs/swagger';
import { AssistantAction } from '@prisma/client';
import { TelegramActionView } from '../../telegram/interfaces/telegram-action-view.interface.js';
import { StaffNotificationTextDto } from '../../staff-notifications/dto/staff-notification-text.dto.js';
import { actionView } from '../rules/action-view.js';

/** The same action once more, with something else. */
class AssistantActionOtherDto {
  @ApiProperty({ type: String })
  label: string;

  @ApiProperty({ type: String, format: 'uuid' })
  request: string;
}

/** The rest of the request, once this action has ended. */
class AssistantActionNextDto extends AssistantActionOtherDto {
  @ApiProperty({ type: Number, description: 'The place of the choice' })
  index: number;
}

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

  @ApiProperty({ type: () => AssistantActionOtherDto, nullable: true })
  other: TelegramActionView['other'];

  @ApiProperty({ type: String })
  drop: string;

  @ApiProperty({ type: () => AssistantActionNextDto, nullable: true })
  next: TelegramActionView['next'];

  static from(action: AssistantAction): AssistantActionDto {
    return Object.assign(
      new AssistantActionDto(),
      actionView(action, new Date()),
    );
  }
}
