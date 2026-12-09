import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsKpiDto } from '../../../dashboard/dto/analytics-kpi.dto.js';
import { AnalyticsBookingTileDto } from './analytics-booking-tile.dto.js';

export class AnalyticsBookingsTilesDto {
  @ApiProperty({ type: AnalyticsKpiDto, description: 'Every booking that starts in the period' })
  total: AnalyticsKpiDto;

  @ApiProperty({ type: AnalyticsBookingTileDto })
  completed: AnalyticsBookingTileDto;

  @ApiProperty({ type: AnalyticsBookingTileDto, description: 'Fewer is better' })
  cancelled: AnalyticsBookingTileDto;

  @ApiProperty({ type: AnalyticsBookingTileDto, description: 'Fewer is better' })
  noShow: AnalyticsBookingTileDto;

  @ApiProperty({
    type: AnalyticsKpiDto,
    description: 'Price of cancelled and no-show bookings. Less is better',
  })
  lostRevenue: AnalyticsKpiDto;
}
