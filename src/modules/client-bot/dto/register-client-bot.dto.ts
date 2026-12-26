import { ApiProperty } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import regularExpressions from '../../../shared/regular-expressions.js';
import { ClientBotManaged } from '../interfaces/client-bot-managed.interface.js';

export class RegisterClientBotDto {
  @ApiProperty({ type: 'integer', format: 'int64' })
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  telegramBotId: number;

  @ApiProperty({ description: 'Without «@»' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  username: string;

  @ApiProperty()
  @IsString()
  @Matches(regularExpressions.telegramBotToken)
  token: string;

  @ApiProperty({ type: 'integer', format: 'int64' })
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  ownerTelegramUserId: number;

  static toManaged(dto: RegisterClientBotDto): ClientBotManaged {
    return {
      telegramBotId: BigInt(dto.telegramBotId),
      username: dto.username,
      token: dto.token,
      ownerTelegramUserId: BigInt(dto.ownerTelegramUserId),
    };
  }
}
