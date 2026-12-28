import { ApiProperty } from '@nestjs/swagger';
import { DialogUnreachable } from '../enums/dialog-unreachable.enum.js';
import { ClientDialogDetails } from '../interfaces/client-dialog-details.interface.js';
import { ClientDialogListItemDto } from './client-dialog-list-item.dto.js';

export class ClientDialogDto extends ClientDialogListItemDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'The nearest visit',
  })
  bookedAt: string | null;

  @ApiProperty({
    enum: DialogUnreachable,
    enumName: 'DialogUnreachable',
    nullable: true,
    description: 'Why an answer would not reach the person',
  })
  unreachable: DialogUnreachable | null;

  static fromDetails(
    dialog: ClientDialogDetails,
    viewerId: string,
  ): ClientDialogDto {
    return {
      ...ClientDialogListItemDto.from(dialog, viewerId),
      bookedAt: dialog.bookedAt?.toISOString() ?? null,
      unreachable: dialog.unreachable,
    };
  }
}
