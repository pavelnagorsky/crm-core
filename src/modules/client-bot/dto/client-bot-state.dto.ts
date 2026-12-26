import { ApiProperty } from '@nestjs/swagger';
import { ClientBotStatus } from '@prisma/client';
import { ClientBotMissing } from '../enums/client-bot-missing.enum.js';
import { ClientBotStateView } from '../interfaces/client-bot-state-view.interface.js';
import { ClientBotDto } from './client-bot.dto.js';
import { ClientBotSettingsDto } from './client-bot-settings.dto.js';

export class ClientBotStateDto {
  @ApiProperty({ description: 'False: this server has no bots of salons' })
  available: boolean;

  @ApiProperty({
    type: () => ClientBotDto,
    nullable: true,
    description: 'ACTIVE or PAUSED',
  })
  working: ClientBotDto | null;

  @ApiProperty({
    type: () => ClientBotDto,
    nullable: true,
    description: 'TESTING: created and not opened to clients yet',
  })
  testing: ClientBotDto | null;

  @ApiProperty({ type: () => ClientBotSettingsDto, nullable: true })
  settings: ClientBotSettingsDto | null;

  @ApiProperty({
    enum: ClientBotMissing,
    enumName: 'ClientBotMissing',
    isArray: true,
    description: 'What the business has to do before clients can use the bot',
  })
  missing: ClientBotMissing[];

  static from(view: ClientBotStateView | null): ClientBotStateDto {
    const find = (isTesting: boolean) => {
      const bot = view?.bots.find(
        ({ status }) => (status === ClientBotStatus.TESTING) === isTesting,
      );
      return bot ? ClientBotDto.from(bot) : null;
    };
    return Object.assign(new ClientBotStateDto(), {
      available: view !== null,
      working: find(false),
      testing: find(true),
      settings: view && ClientBotSettingsDto.from(view.settings),
      missing: view?.missing ?? [],
    });
  }
}
