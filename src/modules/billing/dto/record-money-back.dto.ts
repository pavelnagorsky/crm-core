import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentRefundAccess } from '@prisma/client';
import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';

/** Puts the access in order after a refund past us or a dispute the provider has told about. */
export class RecordMoneyBackDto {
  @ApiProperty({
    format: 'uuid',
    description: 'New key per action, reused for retries',
  })
  @IsUUID()
  idempotencyKey: string;

  @ApiProperty({ enum: PaymentRefundAccess, enumName: 'PaymentRefundAccess' })
  @IsEnum(PaymentRefundAccess)
  access: PaymentRefundAccess;

  @ApiPropertyOptional({ maxLength: 2000 })
  @TrimString()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;

  @ApiPropertyOptional({ maxLength: 255 })
  @TrimString()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reference?: string;
}
