import { ApiProperty } from '@nestjs/swagger';
import { ClientBotAuthor, ClientBotMessage } from '@prisma/client';
import { textStart } from '../../../shared/utils/text-start.js';
import { ClientDialogMessageKind } from '../enums/client-dialog-message-kind.enum.js';
import { kindOf, textOf } from '../rules/dialog-message.js';

const TEXT_LENGTH = 200;

export class ClientDialogLastMessageDto {
  @ApiProperty({ enum: ClientBotAuthor, enumName: 'ClientBotAuthor' })
  author: ClientBotAuthor;

  @ApiProperty({
    enum: ClientDialogMessageKind,
    enumName: 'ClientDialogMessageKind',
  })
  kind: ClientDialogMessageKind;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The start of the text',
  })
  text: string | null;

  @ApiProperty({ type: Boolean, description: 'The reader wrote it' })
  isMine: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: string;

  static from(
    message: ClientBotMessage,
    viewerId: string,
  ): ClientDialogLastMessageDto {
    const text = textOf(message);
    return {
      author: message.author,
      kind: kindOf(message),
      text: text && textStart(text, TEXT_LENGTH),
      isMine: message.staffUserId === viewerId,
      createdAt: message.createdAt.toISOString(),
    };
  }
}
