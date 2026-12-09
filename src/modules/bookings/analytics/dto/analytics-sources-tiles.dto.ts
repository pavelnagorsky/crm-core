import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsKpiDto } from '../../../dashboard/dto/analytics-kpi.dto.js';
import { AnalyticsSourceTileDto } from './analytics-source-tile.dto.js';

export class AnalyticsSourcesTilesDto {
  @ApiProperty({ type: () => AnalyticsKpiDto, description: 'Views of the booking pages and widgets' })
  views: AnalyticsKpiDto;

  @ApiProperty({ type: () => AnalyticsSourceTileDto, description: 'Bookings made online; pct is their share of the views' })
  onlineBookings: AnalyticsSourceTileDto;

  @ApiProperty({ type: () => AnalyticsSourceTileDto, description: 'Online bookings that were completed; pct is their share of the online bookings' })
  came: AnalyticsSourceTileDto;

  @ApiProperty({ type: () => AnalyticsSourceTileDto, description: 'Online bookings that brought a new client; pct is their share of the online bookings' })
  newClients: AnalyticsSourceTileDto;

  @ApiProperty({ type: () => AnalyticsSourceTileDto, description: 'Money of the completed online bookings; pct is its share of the revenue of the location' })
  onlineRevenue: AnalyticsSourceTileDto;
}
