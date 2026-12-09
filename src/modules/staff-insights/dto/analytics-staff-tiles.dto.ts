import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsKpiDto } from '../../dashboard/dto/analytics-kpi.dto.js';

export class AnalyticsStaffTilesDto {
  @ApiProperty({ type: () => AnalyticsKpiDto })
  avgOccupancyPct: AnalyticsKpiDto;

  @ApiProperty({ type: () => AnalyticsKpiDto, description: 'Repeat clients among the masters\' clients' })
  repeatPct: AnalyticsKpiDto;

  @ApiProperty({ type: () => AnalyticsKpiDto })
  newClients: AnalyticsKpiDto;

  @ApiProperty({ type: Number, nullable: true, description: 'All-time average of the masters, one decimal, weighted by review count; null without reviews. No comparison' })
  avgRating: number | null;

  @ApiProperty({ type: () => AnalyticsKpiDto })
  cancelNoShowPct: AnalyticsKpiDto;
}
