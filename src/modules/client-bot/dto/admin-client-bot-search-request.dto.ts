import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';

export class AdminClientBotSearchRequestDto extends PaginationRequestDto {
  @ApiPropertyOptional({
    maxLength: 255,
    description: 'Name of the business or address of the bot',
  })
  @TrimString()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  search?: string;
}
