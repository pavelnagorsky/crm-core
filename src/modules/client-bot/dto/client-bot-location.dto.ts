import { ApiProperty } from '@nestjs/swagger';
import { ClientBotSettingsView } from '../interfaces/client-bot-settings-view.interface.js';

export class ClientBotLocationDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;

  @ApiProperty({ type: String, nullable: true })
  address: string | null;

  @ApiProperty({ description: 'Takes bookings in the bot' })
  enabled: boolean;

  static from(
    location: ClientBotSettingsView['locations'][number],
  ): ClientBotLocationDto {
    return Object.assign(new ClientBotLocationDto(), location);
  }
}
