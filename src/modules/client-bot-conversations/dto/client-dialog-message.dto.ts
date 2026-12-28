import { ApiProperty } from '@nestjs/swagger';
import { ClientBotAuthor, ClientBotMessage } from '@prisma/client';
import { ClientDialogMessageKind } from '../enums/client-dialog-message-kind.enum.js';
import { ClientDialogMessageStatus } from '../enums/client-dialog-message-status.enum.js';
import {
  buttonsOf,
  kindOf,
  statusOf,
  staffLines,
  textOf,
} from '../rules/dialog-message.js';
import { TextLineDto } from './text-line.dto.js';

export class ClientDialogMessageDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ enum: ClientBotAuthor, enumName: 'ClientBotAuthor' })
  author: ClientBotAuthor;

  @ApiProperty({
    enum: ClientDialogMessageKind,
    enumName: 'ClientDialogMessageKind',
  })
  kind: ClientDialogMessageKind;

  @ApiProperty({ type: String, nullable: true })
  text: string | null;

  @ApiProperty({
    type: [TextLineDto],
    nullable: true,
    description: 'The look of an answer of the salon, null of the others',
  })
  lines: TextLineDto[] | null;

  @ApiProperty({
    type: [String],
    description: 'Words on the buttons under it, for a look only',
  })
  buttons: string[];

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Who of the salon wrote it',
  })
  staffName: string | null;

  @ApiProperty({ type: Boolean, description: 'The reader wrote it' })
  isMine: boolean;

  @ApiProperty({ type: Boolean, description: 'GET /photos/:id gives it' })
  hasPhoto: boolean;

  @ApiProperty({
    enum: ClientDialogMessageStatus,
    enumName: 'ClientDialogMessageStatus',
  })
  status: ClientDialogMessageStatus;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: string;

  static from(
    message: ClientBotMessage,
    staffNames: Map<string, string>,
    viewerId: string,
  ): ClientDialogMessageDto {
    return {
      id: message.id,
      author: message.author,
      kind: kindOf(message),
      text: textOf(message),
      lines:
        message.author === ClientBotAuthor.STAFF
          ? staffLines(message).map((spans) => ({ spans }))
          : null,
      buttons: buttonsOf(message),
      staffName: staffNames.get(message.staffUserId ?? '') ?? null,
      isMine: message.staffUserId === viewerId,
      hasPhoto: !!message.photoKey,
      status: statusOf(message),
      createdAt: message.createdAt.toISOString(),
    };
  }
}
