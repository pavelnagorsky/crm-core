import { ApiProperty } from '@nestjs/swagger';
import { PlatformBusinessDto } from '../../platform-businesses/dto/platform-business.dto.js';

export class PlatformAnalyticsActiveBusinessDto {
  @ApiProperty({ type: () => PlatformBusinessDto })
  business: PlatformBusinessDto;

  @ApiProperty({ description: 'New bookings in the period' })
  bookings: number;
}
