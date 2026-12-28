import { ApiProperty } from '@nestjs/swagger';
import { ClientDialog } from '../interfaces/client-dialog.interface.js';
import { personName } from '../rules/person-name.js';
import { ClientDialogClientDto } from './client-dialog-client.dto.js';
import { ClientDialogConversationDto } from './client-dialog-conversation.dto.js';
import { ClientDialogLastMessageDto } from './client-dialog-last-message.dto.js';
import { ClientDialogNameDto } from './client-dialog-name.dto.js';

export class ClientDialogListItemDto {
  @ApiProperty({ type: String })
  chatId: string;

  @ApiProperty({ type: String, description: 'As in Telegram' })
  name: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Confirmed by Telegram',
  })
  phone: string | null;

  @ApiProperty({ type: () => ClientDialogClientDto, nullable: true })
  client: ClientDialogClientDto | null;

  @ApiProperty({
    type: () => ClientDialogNameDto,
    nullable: true,
    description: 'The location the person has chosen',
  })
  location: ClientDialogNameDto | null;

  @ApiProperty({ type: () => ClientDialogLastMessageDto, nullable: true })
  lastMessage: ClientDialogLastMessageDto | null;

  @ApiProperty({
    type: () => ClientDialogConversationDto,
    nullable: true,
    description: 'null: the bot talks to the person itself',
  })
  conversation: ClientDialogConversationDto | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: '«Не отвечать этому человеку» since',
  })
  mutedAt: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'When the person last wrote or pressed something',
  })
  lastMessageAt: string;

  static from(
    {
      chat,
      phone,
      client,
      isClientLinked,
      lastMessage,
      conversation,
    }: ClientDialog,
    viewerId: string,
  ): ClientDialogListItemDto {
    return {
      chatId: chat.id,
      name: personName(chat.name),
      phone,
      client: client && {
        id: client.id,
        firstName: client.firstName,
        lastName: client.lastName,
        isLinked: isClientLinked,
      },
      location: chat.location,
      lastMessage:
        lastMessage && ClientDialogLastMessageDto.from(lastMessage, viewerId),
      conversation:
        conversation &&
        ClientDialogConversationDto.from(conversation, viewerId),
      mutedAt: chat.mutedAt?.toISOString() ?? null,
      lastMessageAt: chat.lastMessageAt.toISOString(),
    };
  }
}
