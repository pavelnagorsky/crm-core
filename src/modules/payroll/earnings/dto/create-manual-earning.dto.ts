import { ApiProperty } from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { IsSignedAmount } from '../../../../shared/decorators/is-signed-amount.decorator.js';
import { TrimString } from '../../../../shared/transforms/trim-string.transform.js';
import { StaffEarningType } from '../enums/staff-earning-type.enum.js';

const manualTypes = [
  StaffEarningType.BONUS,
  StaffEarningType.DEDUCTION,
  StaffEarningType.CORRECTION,
] as const;

export class CreateManualEarningDto {
  @ApiProperty({ enum: manualTypes })
  @IsEnum(manualTypes)
  type: (typeof manualTypes)[number];

  @ApiProperty({
    example: '1500.00',
    description:
      'Bonus must be positive. Deduction may be positive (stored negative) or already negative. Correction is signed.',
  })
  @IsSignedAmount()
  amount: string;

  @ApiProperty({ type: String, maxLength: 1000 })
  @TrimString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;

  @ApiProperty({ type: String, required: false, example: '2026-09-15' })
  @IsOptional()
  @IsDateString()
  earnedOn?: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    description:
      'Made by the client once per opened dialog. A retry with the same key and values returns the first earning; the key with other values: 409 STAFF_EARNING_IDEMPOTENCY_CONFLICT.',
  })
  @IsUUID()
  idempotencyKey: string;
}
