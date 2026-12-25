import { ApiProperty } from '@nestjs/swagger';
import { TelegramLink } from '@prisma/client';
import { TelegramConnectionDto } from './telegram-connection.dto.js';

export class TelegramStateDto {
  @ApiProperty({ description: 'False: this server has no Telegram bot' })
  available: boolean;

  @ApiProperty({ type: () => TelegramConnectionDto, nullable: true })
  connection: TelegramConnectionDto | null;

  static from(available: boolean, link: TelegramLink | null): TelegramStateDto {
    return Object.assign(new TelegramStateDto(), {
      available,
      connection: link && TelegramConnectionDto.fromEntity(link),
    });
  }
}
