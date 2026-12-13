import { ApiProperty } from '@nestjs/swagger';
import { LoyaltyLevel } from '@prisma/client';
import { ApiPercent } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { LoyaltyRewardType } from '../enums/loyalty-reward-type.enum.js';

export class LoyaltyLevelBriefDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ enum: LoyaltyRewardType, enumName: 'LoyaltyRewardType' })
  rewardType: LoyaltyRewardType;

  @ApiPercent()
  servicesPercent: string;

  @ApiPercent()
  productsPercent: string;

  static from(level: LoyaltyLevel): LoyaltyLevelBriefDto {
    return {
      id: level.id,
      name: level.name,
      rewardType: level.rewardType,
      servicesPercent: MoneyUtils.format(level.servicesPercent),
      productsPercent: MoneyUtils.format(level.productsPercent),
    };
  }
}
