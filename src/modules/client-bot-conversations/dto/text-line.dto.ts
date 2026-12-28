import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, ValidateNested } from 'class-validator';
import { REPLY_PARTS } from '../constants/conversation.constants.js';
import { TextSpanDto } from './text-span.dto.js';

export class TextLineDto {
  @ApiProperty({ type: [TextSpanDto] })
  @IsArray()
  @ArrayMaxSize(REPLY_PARTS)
  @ValidateNested({ each: true })
  @Type(() => TextSpanDto)
  spans: TextSpanDto[];
}
