import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { IsCalendarDate } from '../../../shared/time/decorators/is-calendar-date.validator.js';
import { BONUS_LEVELS_MAX } from '../constants/loyalty-bonuses.constants.js';
import { BonusSpendScope } from '../enums/bonus-spend-scope.enum.js';
import { BonusProgramData } from '../interfaces/bonus-program-data.interface.js';
import { SaveLoyaltyLevelDto } from './save-loyalty-level.dto.js';

const BONUS_AMOUNT_MAX = 100000;

export class SaveBonusProgramDto {
  @ApiProperty({ type: Boolean })
  @IsBoolean()
  enabled: boolean;

  @ApiProperty({
    type: String,
    format: 'date',
    description:
      'Count purchases from this day (YYYY-MM-DD) in the brand timezone: purchases before it do not count towards a level. An unchanged value is always accepted; a new one must be in [today - 12 months, today], otherwise 400 VALIDATION_ERROR.',
  })
  @IsCalendarDate()
  countPurchasesFrom: string;

  @ApiProperty({ type: Number, minimum: 1, maximum: 100 })
  @IsInt()
  @Min(1)
  @Max(100)
  maxPaymentPercent: number;

  @ApiProperty({ enum: BonusSpendScope, enumName: 'BonusSpendScope' })
  @IsEnum(BonusSpendScope)
  bonusSpendScope: BonusSpendScope;

  @ApiProperty({
    type: Boolean,
    description: 'Bonuses for selling certificates and abonements.',
  })
  @IsBoolean()
  earnOnPrepaidSales: boolean;

  @ApiProperty({
    type: Number,
    minimum: 30,
    maximum: 1095,
    nullable: true,
    description: 'Days without purchases after which the balance burns; null - never.',
  })
  @IsOptional()
  @IsInt()
  @Min(30)
  @Max(1095)
  expiryDays: number | null;

  @ApiProperty({ type: Number, minimum: 0, maximum: BONUS_AMOUNT_MAX })
  @IsInt()
  @Min(0)
  @Max(BONUS_AMOUNT_MAX)
  welcomeBonus: number;

  @ApiProperty({ type: Number, minimum: 0, maximum: BONUS_AMOUNT_MAX })
  @IsInt()
  @Min(0)
  @Max(BONUS_AMOUNT_MAX)
  referralBonus: number;

  @ApiProperty({
    type: Number,
    minimum: 1,
    maximum: 100,
    nullable: true,
    description: 'Rewards of one referrer per calendar month; null - no limit.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  referralMonthlyLimit: number | null;

  @ApiProperty({
    type: SaveLoyaltyLevelDto,
    isArray: true,
    minItems: 1,
    maxItems: BONUS_LEVELS_MAX,
    description:
      'All levels by ascending threshold, the first one included. 400 LOYALTY_LEVELS_INVALID with { reason: FIRST_NOT_ZERO | NOT_ASCENDING | DUPLICATE_NAME | UNKNOWN_ID }.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BONUS_LEVELS_MAX)
  @ValidateNested({ each: true })
  @Type(() => SaveLoyaltyLevelDto)
  levels: SaveLoyaltyLevelDto[];

  toData(): BonusProgramData {
    return {
      enabled: this.enabled,
      countPurchasesFrom: this.countPurchasesFrom,
      maxPaymentPercent: this.maxPaymentPercent,
      bonusSpendScope: this.bonusSpendScope,
      earnOnPrepaidSales: this.earnOnPrepaidSales,
      expiryDays: this.expiryDays ?? null,
      welcomeBonus: this.welcomeBonus,
      referralBonus: this.referralBonus,
      referralMonthlyLimit: this.referralMonthlyLimit ?? null,
      levels: this.levels.map((level) => ({
        id: level.id ?? null,
        name: level.name,
        threshold: MoneyUtils.decimal(level.threshold),
        rewardType: level.rewardType,
        servicesPercent: MoneyUtils.decimal(level.servicesPercent),
        productsPercent: MoneyUtils.decimal(level.productsPercent),
      })),
    };
  }
}
