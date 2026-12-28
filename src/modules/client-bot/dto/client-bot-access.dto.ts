import { ApiProperty } from '@nestjs/swagger';
import { ClientBotAccess } from '../interfaces/client-bot-access.interface.js';

export class ClientBotAccessDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ type: 'integer', format: 'int64' })
  telegramBotId: number;

  @ApiProperty()
  token: string;

  static from({
    id,
    telegramBotId,
    token,
  }: ClientBotAccess): ClientBotAccessDto {
    return Object.assign(new ClientBotAccessDto(), {
      id,
      telegramBotId,
      token,
    });
  }
}
