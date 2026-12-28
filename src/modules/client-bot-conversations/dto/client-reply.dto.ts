import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';
import { REPLY_LENGTH } from '../constants/conversation.constants.js';

export class ClientReplyDto {
  @ApiProperty({ type: String, maxLength: REPLY_LENGTH })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(REPLY_LENGTH)
  text: string;

  @ApiProperty({
    type: Number,
    description: 'The message of the bot the text answers',
  })
  @IsInt()
  @IsPositive()
  replyToMessageId: number;

  @ApiProperty({
    example: 'telegram:100:42',
    description: 'Of the message with the text: a repeat is sent once',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  externalId: string;
}
