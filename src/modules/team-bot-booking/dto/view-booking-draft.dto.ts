import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class ViewBookingDraftDto {
  @ApiPropertyOptional({
    description: 'Services of this category; `none` - without one',
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  categoryId?: string;
}
