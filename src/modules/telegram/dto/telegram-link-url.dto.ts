import { ApiProperty } from '@nestjs/swagger';
import { TelegramLinkUrl } from '../interfaces/telegram-link-url.interface.js';

export class TelegramLinkUrlDto {
  @ApiProperty({ example: 'https://t.me/klendo_bot?start=...' })
  url: string;

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt: Date;

  static from(link: TelegramLinkUrl): TelegramLinkUrlDto {
    return Object.assign(new TelegramLinkUrlDto(), link);
  }
}
