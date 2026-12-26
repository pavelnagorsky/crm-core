import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsOptional,
  IsString,
  IsUrl,
  MaxLength,
} from 'class-validator';
import { TextSpan } from '../../client-bot/interfaces/text-span.interface.js';
import { LINK_LENGTH } from '../constants/conversation.constants.js';

export class TextSpanDto implements TextSpan {
  @ApiProperty({ type: String })
  @IsString()
  text: string;

  @ApiProperty({ type: Boolean, required: false })
  @IsOptional()
  @IsBoolean()
  bold?: boolean;

  @ApiProperty({ type: Boolean, required: false })
  @IsOptional()
  @IsBoolean()
  italic?: boolean;

  @ApiProperty({ type: Boolean, required: false })
  @IsOptional()
  @IsBoolean()
  strike?: boolean;

  @ApiProperty({ type: String, required: false, maxLength: LINK_LENGTH })
  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(LINK_LENGTH)
  url?: string;
}
