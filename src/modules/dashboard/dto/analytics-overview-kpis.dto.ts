import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsKpiDto } from './analytics-kpi.dto.js';

export class AnalyticsOverviewKpisDto {
  @ApiProperty({ type: AnalyticsKpiDto })
  revenue: AnalyticsKpiDto;

  @ApiProperty({ type: AnalyticsKpiDto, description: 'Completed visits' })
  visits: AnalyticsKpiDto;

  @ApiProperty({ type: AnalyticsKpiDto })
  avgCheck: AnalyticsKpiDto;

  @ApiProperty({ type: AnalyticsKpiDto })
  occupancyPct: AnalyticsKpiDto;

  @ApiProperty({
    type: AnalyticsKpiDto,
    description: 'Share of completed visits by clients who came before',
  })
  repeatVisitsPct: AnalyticsKpiDto;
}
