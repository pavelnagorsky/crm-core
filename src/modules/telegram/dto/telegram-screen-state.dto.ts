import { ApiProperty } from '@nestjs/swagger';
import { TelegramAwaitedText } from '@prisma/client';
import {
  IsEnum,
  IsNotEmpty,
  IsString,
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
}
