import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';
import { IsClientPaymentKey } from '../../payments/decorators/is-client-payment-key.decorator.js';
import {
  ABONEMENT_REASON_MAX_LENGTH,
  ABONEMENT_WRITE_OFF_MAX_VISITS,
} from '../constants/loyalty-abonements.constants.js';

export class WriteOffAbonementDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
    description:
      'The counter: required with PER_SERVICE (400 VALIDATION_ERROR { field: counterId }); SHARED takes its only counter.',
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  counterId?: string | null;

  @ApiProperty({
    type: Number,
    minimum: 1,
    maximum: ABONEMENT_WRITE_OFF_MAX_VISITS,
    description: 'At most the free visits of the counter (409 ABONEMENT_NOT_ENOUGH_VISITS { free }).',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(ABONEMENT_WRITE_OFF_MAX_VISITS)
  visits: number;

  @ApiProperty({ type: String, minLength: 1, maxLength: ABONEMENT_REASON_MAX_LENGTH })
  @IsString()
  @TrimString()
  @IsNotEmpty()
  @MaxLength(ABONEMENT_REASON_MAX_LENGTH)
  reason: string;

  @ApiProperty({
    type: String,
    maxLength: 100,
    description: 'A retry with the same key returns the card without a second write-off.',
  })
  @IsString()
  @TrimString()
  @IsNotEmpty()
  @MaxLength(100)
  @IsClientPaymentKey()
  idempotencyKey: string;
}
