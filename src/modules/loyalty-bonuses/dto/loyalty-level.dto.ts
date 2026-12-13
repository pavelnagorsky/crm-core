import { ApiProperty } from '@nestjs/swagger';
import { LoyaltyLevel } from '@prisma/client';
import {
  ApiPercent,
  ApiPrice,
} from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { LoyaltyRewardType } from '../enums/loyalty-reward-type.enum.js';

export class LoyaltyLevelDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiPrice({ description: 'Spend of 12 months the level starts from; "0.00" for the first level.' })
  threshold: string;

  @ApiProperty({ enum: LoyaltyRewardType, enumName: 'LoyaltyRewardType' })
  rewardType: LoyaltyRewardType;

  @ApiPercent()
  servicesPercent: string;

  @ApiPercent()
  productsPercent: string;

  @ApiProperty({
    type: Number,
    description:
      'Accounts on this level; for the first level - clients with purchases in the level window and no level.',
  })
  clientsCount: number;

  static from(level: LoyaltyLevel, clientsCount: number): LoyaltyLevelDto {
    const dto = new LoyaltyLevelDto();
    dto.id = level.id;
    dto.name = level.name;
    dto.threshold = MoneyUtils.format(level.threshold);
    dto.rewardType = level.rewardType;
    dto.servicesPercent = MoneyUtils.format(level.servicesPercent);
    dto.productsPercent = MoneyUtils.format(level.productsPercent);
    dto.clientsCount = clientsCount;
    return dto;
  }
}
