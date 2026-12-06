import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';
import { IsSignedAmount } from '../../../../shared/decorators/is-signed-amount.decorator.js';
import { TrimString } from '../../../../shared/transforms/trim-string.transform.js';

export class CreatePayrollCorrectionDto {
  @IsSignedAmount()
  amount: string;

  @ApiProperty({ type: String, maxLength: 1000 })
  @TrimString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    description:
      'Made by the client once per opened dialog. A retry with the same key and values returns the first earning; the key with other values: 409 STAFF_EARNING_IDEMPOTENCY_CONFLICT.',
  })
  @IsUUID()
  idempotencyKey: string;
}
