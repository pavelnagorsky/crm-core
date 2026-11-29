import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class PublicPromotionQueryDto {
  @ApiPropertyOptional({
    type: String,
    maxLength: 32,
    example: 'AUTUMN',
    description: 'Code of the shared link, compared case-insensitively.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  code?: string;
}
