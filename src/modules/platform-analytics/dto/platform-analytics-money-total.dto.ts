import { ApiProperty } from '@nestjs/swagger';
import { PlatformAnalyticsAmountDto } from './platform-analytics-amount.dto.js';

export class PlatformAnalyticsMoneyTotalDto {
  @ApiProperty({
    type: () => PlatformAnalyticsAmountDto,
    isArray: true,
    description: 'An entry for each currency',
  })
  amounts: PlatformAnalyticsAmountDto[];

  @ApiProperty({ description: 'How many businesses it comes from' })
  businesses: number;
}
