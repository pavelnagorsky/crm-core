import { ApiProperty } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { TelegramContact } from '../interfaces/telegram-contact.interface.js';

/** Who writes to the bot. The bot works only in private chats, so both ids are positive. */
export class TelegramContactDto {
  @ApiProperty({ type: 'integer', format: 'int64' })
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  telegramUserId: number;

  @ApiProperty({ type: 'integer', format: 'int64' })
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  chatId: number;

  @ApiProperty({ type: String, nullable: true, description: 'Without «@»' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  username: string | null;

  @ApiProperty({ description: 'First and last name in Telegram' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  name: string;

  static toContact(dto: TelegramContactDto): TelegramContact {
    return {
      telegramUserId: BigInt(dto.telegramUserId),
      chatId: BigInt(dto.chatId),
      username: dto.username || null,
      name: dto.name,
    };
  }
}
