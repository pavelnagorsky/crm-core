import { ApiProperty } from '@nestjs/swagger';
import { PlatformBusinessDto } from '../../platform-businesses/dto/platform-business.dto.js';
import { PlatformExpiring } from '../interfaces/platform-expiring.interface.js';
import { ExpiringBusinessDto } from './expiring-business.dto.js';
import { PlatformMoneyDto } from './platform-money.dto.js';

export class ExpiringDto {
  @ApiProperty({
    type: () => ExpiringBusinessDto,
    isArray: true,
    description: 'The soonest first',
  })
  items: ExpiringBusinessDto[];

  @ApiProperty({ type: () => PlatformMoneyDto, isArray: true })
  expected: PlatformMoneyDto[];

  static fromExpiring({ items, expected }: PlatformExpiring): ExpiringDto {
    return Object.assign(new ExpiringDto(), {
      items: items.map(({ business, subscription }) => ({
        business: PlatformBusinessDto.fromRow(business),
        expected:
          subscription.expected &&
          PlatformMoneyDto.fromMoney(subscription.expected),
        hasPaid: subscription.hasPaid,
        isRenewalExpected: subscription.isRenewalExpected,
      })),
      expected: expected.map((sum) => PlatformMoneyDto.fromMoney(sum)),
    });
  }
}
