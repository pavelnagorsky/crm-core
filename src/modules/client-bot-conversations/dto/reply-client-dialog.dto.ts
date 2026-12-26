import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { REPLY_PARTS } from '../constants/conversation.constants.js';
import { IsReply } from '../validators/is-reply.validator.js';
import { TextLineDto } from './text-line.dto.js';

export class ReplyClientDialogDto {
  @ApiProperty({ type: [TextLineDto], description: 'Empty only with a photo' })
  @IsArray()
  @ArrayMaxSize(REPLY_PARTS)
  @ValidateNested({ each: true })
  @Type(() => TextLineDto)
  @IsReply()
  lines: TextLineDto[];

  @ApiProperty({
    type: String,
    required: false,
    description: 'From POST /photos of this chat',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  photoId?: string;

  @ApiProperty({
    type: Boolean,
    description: 'Answer although somebody else leads the talk',
  })
  @IsBoolean()
  takeOver: boolean;

  @ApiProperty({
    type: String,
    description: 'Of this answer: a repeat is sent once',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  idempotencyKey: string;
}
