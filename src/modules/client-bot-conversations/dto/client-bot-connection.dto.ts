import { ApiProperty } from '@nestjs/swagger';
import { ClientBotConnection } from '../interfaces/client-bot-connection.interface.js';

export class ClientBotConnectionDto {
  @ApiProperty({ format: 'uuid' })
  chatId: string;

  @ApiProperty({
    format: 'uuid',
    description: 'The location whose «Диалоги» show the chat to this reader',
  })
  locationId: string;

  @ApiProperty({ description: 'When the client came to the bot' })
  connectedAt: Date;

  static from(connection: ClientBotConnection): ClientBotConnectionDto {
    return Object.assign(new ClientBotConnectionDto(), connection);
  }
}
