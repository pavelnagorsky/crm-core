import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

export class AttentionRequestDto {
  @ApiProperty({
    required: false,
    format: 'uuid',
    description: 'Only one business',
  })
  @IsOptional()
  @IsUUID()
  brandId?: string;
}
