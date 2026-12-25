import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { QUESTION_LIMIT } from '../constants/assistant-chat.constants.js';
import { AssistantChoiceDto } from './assistant-choice.dto.js';
import { InviteQuestionDto } from './invite-question.dto.js';

/** Exactly one of `text`, `choice`, `retry`, `invite` and `reviewCard`. */
export class AskAssistantDto {
  @ApiProperty({
    required: false,
    format: 'uuid',
    description: 'Of a `text`; a button knows its business itself',
  })
  @IsOptional()
  @IsUUID()
  brandId?: string;

  @ApiProperty({
    example: 'telegram:100:42',
    description: 'Of the message in the channel: a repeat asks once',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  externalId: string;

  @ApiProperty({ required: false, maxLength: QUESTION_LIMIT })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(QUESTION_LIMIT)
  text?: string;

  @ApiProperty({ required: false, type: () => AssistantChoiceDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => AssistantChoiceDto)
  choice?: AssistantChoiceDto;

  @ApiProperty({
    required: false,
    format: 'uuid',
    description: 'A failed request to ask again',
  })
  @IsOptional()
  @IsUUID()
  retry?: string;

  @ApiProperty({
    required: false,
    type: () => InviteQuestionDto,
    description: '«Кого позвать?»: whom to invite to the free time of the day',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => InviteQuestionDto)
  invite?: InviteQuestionDto;

  @ApiProperty({
    required: false,
    format: 'uuid',
    description: '«Ответить с ИИ»: the card of the review',
  })
  @IsOptional()
  @IsUUID()
  reviewCard?: string;
}
