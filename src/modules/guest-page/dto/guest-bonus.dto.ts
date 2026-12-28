import { ApiProperty } from '@nestjs/swagger';
import { ApiPercent } from '../../../shared/decorators/api-decimal.decorator.js';
import { PublicLoyaltyBonusDto } from '../../loyalty-public/dto/public-loyalty-bonus.dto.js';
import { LoyaltyRewardType } from '../../loyalty-bonuses/enums/loyalty-reward-type.enum.js';

/** Bonuses with what a visit brings: that explains an empty balance. */
export class GuestBonusDto extends PublicLoyaltyBonusDto {
  @ApiProperty({ enum: LoyaltyRewardType, enumName: 'LoyaltyRewardType' })
  rewardType: LoyaltyRewardType;

  @ApiPercent()
  servicesPercent: string;

  @ApiPercent()
  productsPercent: string;
}
