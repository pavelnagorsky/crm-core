import { ApiProperty } from '@nestjs/swagger';
import { ClientDialogPage } from '../interfaces/client-dialog-page.interface.js';
import { ClientDialogMessageDto } from './client-dialog-message.dto.js';

export class ClientDialogMessagesDto {
  @ApiProperty({
    type: () => ClientDialogMessageDto,
    isArray: true,
    description: 'From new to old',
  })
  items: ClientDialogMessageDto[];

  @ApiProperty({
    type: Boolean,
    description: 'There are older ones: ask with `before` - the last id here',
  })
  hasMore: boolean;

  static from(
    { items, hasMore, staffNames }: ClientDialogPage,
    viewerId: string,
  ): ClientDialogMessagesDto {
    return {
      items: items.map((item) =>
        ClientDialogMessageDto.from(item, staffNames, viewerId),
      ),
      hasMore,
    };
  }
}
