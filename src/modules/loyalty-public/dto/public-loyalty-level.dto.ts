import { ApiProperty } from '@nestjs/swagger';
import { ApiPercent } from '../../../shared/decorators/api-decimal.decorator.js';
import { LoyaltyRewardType } from '../../loyalty-bonuses/enums/loyalty-reward-type.enum.js';

export class PublicLoyaltyLevelDto {
  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ enum: LoyaltyRewardType, enumName: 'LoyaltyRewardType' })
  rewardType: LoyaltyRewardType;

  @ApiPercent()
  servicesPercent: string;

  @ApiPercent()
  productsPercent: string;

  @ApiProperty({ type: String, format: 'date', nullable: true, description: 'The level holds until this day; null on the first level.' })
  reviewOn: string | null;
}
