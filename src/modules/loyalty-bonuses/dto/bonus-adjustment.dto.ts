import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  BONUS_ADJUSTMENT_KEY_MAX_LENGTH,
  BONUS_ADJUSTMENT_MAX_AMOUNT,
  BONUS_ADJUSTMENT_MAX_CLIENTS,
  BONUS_ADJUSTMENT_REASON_MAX_LENGTH,
} from '../constants/loyalty-bonuses.constants.js';
import { BonusAdjustmentKind } from '../enums/bonus-adjustment-kind.enum.js';
import { BonusAdjustmentInput } from '../interfaces/bonus-adjustment-input.interface.js';

export class BonusAdjustmentDto {
  @ApiProperty({ type: [String], format: 'uuid', description: 'Clients of the brand, 1 to 500.' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BONUS_ADJUSTMENT_MAX_CLIENTS)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  clientIds: string[];

  @ApiProperty({ enum: BonusAdjustmentKind, enumName: 'BonusAdjustmentKind' })
  @IsEnum(BonusAdjustmentKind)
  kind: BonusAdjustmentKind;

  @ApiProperty({
    type: Number,
    minimum: 1,
    maximum: BONUS_ADJUSTMENT_MAX_AMOUNT,
    description: 'Whole bonuses per client. DEDUCT takes at most the balance.',
  })
  @IsInt()
  @Min(1)
  @Max(BONUS_ADJUSTMENT_MAX_AMOUNT)
  amount: number;

  @ApiProperty({ type: String, maxLength: BONUS_ADJUSTMENT_REASON_MAX_LENGTH, description: 'The client does not see it.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(BONUS_ADJUSTMENT_REASON_MAX_LENGTH)
  reason: string;

  @ApiProperty({
    type: Boolean,
    description: 'GRANT: an SMS BONUS_EARNED to each client from locationId, whatever its switch; no email. Ignored for DEDUCT.',
  })
  @IsBoolean()
  notify: boolean;

  @ApiProperty({ type: String, format: 'uuid', description: 'Active location of the brand the SMS goes from.' })
  @IsUUID()
  locationId: string;

  @ApiProperty({
    type: String,
    maxLength: BONUS_ADJUSTMENT_KEY_MAX_LENGTH,
    description: 'A repeat with the same key returns the first result and changes nothing.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(BONUS_ADJUSTMENT_KEY_MAX_LENGTH)
  idempotencyKey: string;

  toInput(): BonusAdjustmentInput {
    return {
      clientIds: this.clientIds,
      kind: this.kind,
      amount: this.amount,
      reason: this.reason.trim(),
      notify: this.kind === BonusAdjustmentKind.GRANT && this.notify,
      locationId: this.locationId,
      idempotencyKey: this.idempotencyKey,
    };
  }
}
