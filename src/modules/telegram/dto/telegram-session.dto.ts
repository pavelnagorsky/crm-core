import { ApiProperty } from '@nestjs/swagger';
import { TelegramSession } from '../interfaces/telegram-session.interface.js';
import { TelegramAssistantDto } from './telegram-assistant.dto.js';
import { TelegramPersonDto } from './telegram-person.dto.js';
import { TelegramSessionBrandDto } from './telegram-session-brand.dto.js';
import { TelegramSessionLinksDto } from './telegram-session-links.dto.js';
import { TelegramSessionLocationDto } from './telegram-session-location.dto.js';

export class TelegramSessionDto {
  @ApiProperty({ description: '10 minutes, for this update only' })
  accessToken: string;

  @ApiProperty({ type: () => TelegramPersonDto })
  person: TelegramPersonDto;

  @ApiProperty({
    description:
      'An administrator of Klendo: may choose any business, found with `GET /brands?search=`',
  })
  admin: boolean;

  @ApiProperty({ type: () => TelegramSessionBrandDto, isArray: true })
  brands: TelegramSessionBrandDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Name of the chosen business the person lost. Kept until another one is chosen; when only one is left, it is ' +
      'chosen by itself and the loss is said once.',
  })
  lostBrand: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Null: several businesses and none chosen, or none at all',
  })
  currentBrandId: string | null;

  @ApiProperty({
    type: () => TelegramSessionLocationDto,
    isArray: true,
    description: 'Of the current business; empty while it is closed',
  })
  locations: TelegramSessionLocationDto[];

  @ApiProperty({ type: () => TelegramAssistantDto })
  assistant: TelegramAssistantDto;

  @ApiProperty({ type: () => TelegramSessionLinksDto })
  links: TelegramSessionLinksDto;

  static from(session: TelegramSession): TelegramSessionDto {
    return Object.assign(new TelegramSessionDto(), session);
  }
}
