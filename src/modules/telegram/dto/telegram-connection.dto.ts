import { ApiProperty } from '@nestjs/swagger';
import { TelegramLink } from '@prisma/client';

export class TelegramConnectionDto {
  @ApiProperty({ description: 'Name in Telegram' })
  name: string;

  @ApiProperty({ type: String, nullable: true, description: 'Without «@»' })
  username: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  connectedAt: Date;

  static fromEntity(link: TelegramLink): TelegramConnectionDto {
    return Object.assign(new TelegramConnectionDto(), {
      name: link.name,
      username: link.username,
      connectedAt: link.connectedAt,
    });
  }
}
