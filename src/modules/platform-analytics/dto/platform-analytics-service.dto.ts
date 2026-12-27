import { ApiProperty } from '@nestjs/swagger';
import { PopularService } from '../../bookings/interfaces/popular-service.interface.js';
import { PlatformAnalyticsAmountDto } from './platform-analytics-amount.dto.js';

export class PlatformAnalyticsServiceDto {
  @ApiProperty({ description: 'The most usual spelling of the name' })
  title: string;

  @ApiProperty({ description: 'At least 2' })
  businesses: number;

  @ApiProperty()
  bookings: number;

  @ApiProperty({
    type: () => PlatformAnalyticsAmountDto,
    description: 'In the most usual currency of the service',
  })
  averagePrice: PlatformAnalyticsAmountDto;

  static fromService(service: PopularService): PlatformAnalyticsServiceDto {
    const { title, businesses, bookings, currency, averagePrice } = service;
    return Object.assign(new PlatformAnalyticsServiceDto(), {
      title,
      businesses,
      bookings,
      averagePrice: PlatformAnalyticsAmountDto.fromMoney({
        currency,
        amount: averagePrice,
      }),
    });
  }
}
