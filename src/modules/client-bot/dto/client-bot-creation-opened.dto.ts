import { ApiProperty } from '@nestjs/swagger';
import { ClientBotCreationStatus } from '../enums/client-bot-creation-status.enum.js';
import { ClientBotCreationOpened } from '../interfaces/client-bot-creation-opened.interface.js';

export class ClientBotCreationOpenedDto {
  @ApiProperty({
    enum: ClientBotCreationStatus,
    enumName: 'ClientBotCreationStatus',
  })
  status: ClientBotCreationStatus;

  @ApiProperty({ type: String, nullable: true })
  brandName: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Suggested name of the bot',
  })
  name: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Suggested address, without «@»',
  })
  username: string | null;

  static from(opened: ClientBotCreationOpened): ClientBotCreationOpenedDto {
    return Object.assign(new ClientBotCreationOpenedDto(), opened);
  }
}
