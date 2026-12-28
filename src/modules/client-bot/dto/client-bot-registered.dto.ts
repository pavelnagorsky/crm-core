import { ApiProperty } from '@nestjs/swagger';
import { ClientBotRegisteredStatus } from '../enums/client-bot-registered-status.enum.js';
import { ClientBotRegistered } from '../interfaces/client-bot-registered.interface.js';

export class ClientBotRegisteredDto {
  @ApiProperty({
    enum: ClientBotRegisteredStatus,
    enumName: 'ClientBotRegisteredStatus',
  })
  status: ClientBotRegisteredStatus;

  @ApiProperty({ type: String, nullable: true })
  brandName: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The page of the bot in the cabinet',
  })
  url: string | null;

  static from(registered: ClientBotRegistered): ClientBotRegisteredDto {
    return Object.assign(new ClientBotRegisteredDto(), registered);
  }
}
