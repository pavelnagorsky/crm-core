import { ApiProperty } from '@nestjs/swagger';
import { PlatformRequestEventKind } from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import regularExpressions from '../../../shared/regular-expressions.js';
import { TelegramRequestEvent } from '../interfaces/telegram-request-event.interface.js';

const MAX_CASE = 1_000_000;

export class TelegramRequestEventDto implements TelegramRequestEvent {
  @ApiProperty({
    maxLength: 120,
    description: 'The topic and the number of the event; a repeat adds nothing',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  eventKey: string;

  @ApiProperty({
    enum: PlatformRequestEventKind,
    enumName: 'PlatformRequestEventKind',
  })
  @IsEnum(PlatformRequestEventKind)
  kind: PlatformRequestEventKind;

  @ApiProperty({
    format: 'date-time',
    description: 'Never the same for two events of a topic',
  })
  @IsDateString()
  at: string;

  @ApiProperty({ maxLength: 64 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  topicId: string;

  @ApiProperty({
    minimum: 1,
    description:
      'The number of the talk in the topic: the first message after closing starts a new one',
  })
  @IsInt()
  @Min(1)
  @Max(MAX_CASE)
  case: number;

  @ApiProperty({ maxLength: 300, example: 'https://t.me/c/1234567890/15' })
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(300)
  topicUrl: string;

  @ApiProperty({ example: '123456789' })
  @IsString()
  @Matches(regularExpressions.telegramUserId)
  telegramUserId: string;

  @ApiProperty({
    type: String,
    maxLength: 200,
    nullable: true,
    description: 'The name in Telegram; null: the bot does not remember it',
  })
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string | null;
}
