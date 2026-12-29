import { ApiProperty } from '@nestjs/swagger';
import { PlatformBusinessDto } from '../../platform-businesses/dto/platform-business.dto.js';
import { PlatformMoneyDto } from './platform-money.dto.js';

export class ExpiringBusinessDto {
  @ApiProperty({ type: () => PlatformBusinessDto })
  business: PlatformBusinessDto;

  @ApiProperty({
    type: () => PlatformMoneyDto,
    nullable: true,
    description: 'The next payment of a paying business',
  })
  expected: PlatformMoneyDto | null;

  @ApiProperty({ description: 'Paid for the plan at least once' })
  hasPaid: boolean;

  @ApiProperty({ description: 'A saved card will be charged by itself' })
  isRenewalExpected: boolean;
}
