import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';

/** Returns the whole money that bought nothing. */
export class RefundMoneyDto {
  @ApiProperty({
    format: 'uuid',
    description: 'New key per action, reused for retries',
  })
  @IsUUID()
  idempotencyKey: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @TrimString()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;
}
