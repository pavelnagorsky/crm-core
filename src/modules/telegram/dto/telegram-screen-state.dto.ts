import regularExpressions from '../../../shared/regular-expressions.js';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TelegramAwaitedText } from '@prisma/client';
import {
  IsEnum,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ASKED_TEXT_LENGTH } from '../constants/telegram.constants.js';

export class TelegramScreenStateDto {
  @ApiProperty({
    enum: TelegramAwaitedText,
    enumName: 'TelegramAwaitedText',
    nullable: true,
    description: 'What the next text is: the name of a client or of a business',
  })
  @ValidateIf(({ awaitedText }: TelegramScreenStateDto) => awaitedText !== null)
  @IsEnum(TelegramAwaitedText)
  awaitedText: TelegramAwaitedText | null;

  @ApiProperty({
    type: String,
    nullable: true,
    maxLength: ASKED_TEXT_LENGTH,
    description: 'What the person typed, for the button «Спросить ИИ»',
  })
  @ValidateIf(({ askedText }: TelegramScreenStateDto) => askedText !== null)
  @IsString()
  @IsNotEmpty()
  @MaxLength(ASKED_TEXT_LENGTH)
  askedText: string | null;

  @ApiPropertyOptional({
    type: String,
    example: '2026-12-30',
    nullable: true,
    description: 'The day the screen shows, for «а в этот день?» to the AI',
  })
  @ValidateIf(({ day }: TelegramScreenStateDto) => day != null)
  @Matches(regularExpressions.calendarDate)
  day?: string | null;
}
