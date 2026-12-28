import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { PaginationRequestDto } from '../../../shared/dto/pagination-request.dto.js';

export class PlatformNotesRequestDto extends PaginationRequestDto {
  @ApiProperty({
    required: false,
    format: 'uuid',
    description:
      'The business of the notes; exactly one of brandId, userId and requestId',
  })
  @IsOptional()
  @IsUUID()
  brandId?: string;

  @ApiProperty({ required: false, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiProperty({ required: false, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  requestId?: string;
}
