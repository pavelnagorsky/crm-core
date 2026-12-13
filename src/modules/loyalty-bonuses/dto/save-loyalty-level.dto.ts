import { ApiProperty } from '@nestjs/swagger';
import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { IsPercent } from '../../../shared/decorators/is-percent.decorator.js';
import { IsPrice } from '../../../shared/decorators/is-price.decorator.js';
import { BONUS_LEVEL_NAME_MAX_LENGTH } from '../constants/loyalty-bonuses.constants.js';
import { LoyaltyRewardType } from '../enums/loyalty-reward-type.enum.js';

export class SaveLoyaltyLevelDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
    description: 'Set - an edit of this level of the program; absent - a new level.',
  })
  @IsOptional()
  @IsUUID()
  id?: string | null;

  @ApiProperty({
    type: String,
    minLength: 1,
    maxLength: BONUS_LEVEL_NAME_MAX_LENGTH,
    description: 'Unique in the program, case ignored.',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(BONUS_LEVEL_NAME_MAX_LENGTH)
  name: string;

  /** Spend of 12 months the level starts from: "0.00" for the first level, then strictly ascending, up to 10000000.00. */
  @IsPrice()
  threshold: string;

  @ApiProperty({ enum: LoyaltyRewardType, enumName: 'LoyaltyRewardType' })
  @IsEnum(LoyaltyRewardType)
  rewardType: LoyaltyRewardType;

  @IsPercent()
  servicesPercent: string;

  @IsPercent()
  productsPercent: string;
}
