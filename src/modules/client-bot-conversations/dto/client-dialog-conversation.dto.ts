import { ApiProperty } from '@nestjs/swagger';
import { ClientBotConversationStatus } from '@prisma/client';
import { ClientDialogConversation } from '../interfaces/client-dialog-conversation.interface.js';
import { ClientDialogNameDto } from './client-dialog-name.dto.js';

const UNNAMED = 'Сотрудник';

/** The open talk with a person of the salon. */
export class ClientDialogConversationDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({
    enum: ClientBotConversationStatus,
    enumName: 'ClientBotConversationStatus',
    description: 'Never CLOSED here',
  })
  status: ClientBotConversationStatus;

  @ApiProperty({
    type: () => ClientDialogNameDto,
    nullable: true,
    description: 'Leads the talk',
  })
  staff: ClientDialogNameDto | null;

  @ApiProperty({ type: Boolean, description: 'The viewer leads it' })
  isMine: boolean;

  @ApiProperty({
    type: Boolean,
    description: 'The bot is silent: a person leads the talk now',
  })
  isLed: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'The client waits for an answer since; null: does not wait',
  })
  waitingSince: string | null;

  static from(
    { row, staffName, isLed }: ClientDialogConversation,
    viewerId: string,
  ): ClientDialogConversationDto {
    return {
      id: row.id,
      status: row.status,
      staff: row.staffUserId
        ? { id: row.staffUserId, name: staffName ?? UNNAMED }
        : null,
      isMine: row.staffUserId === viewerId,
      isLed,
      waitingSince: row.waitingSince?.toISOString() ?? null,
    };
  }
}
