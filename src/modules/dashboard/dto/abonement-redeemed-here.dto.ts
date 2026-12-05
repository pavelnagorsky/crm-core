import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { AbonementRedeemedHere } from '../../loyalty/interfaces/abonement-redeemed-here.interface.js';

export class AbonementRedeemedHereDto {
  @ApiPrice({
    description: 'Money value of the visits taken from abonements at this location.',
  })
  value: string;

  @ApiProperty({
    type: Number,
    description:
      'Visits taken from abonements at this location in the period, any abonement (visits written off by hand included).',
  })
  visits: number;

  static fromRedeemed(redeemed: AbonementRedeemedHere): AbonementRedeemedHereDto {
    return Object.assign(new AbonementRedeemedHereDto(), {
      value: MoneyUtils.format(redeemed.value),
      visits: redeemed.visits,
    });
  }
}
