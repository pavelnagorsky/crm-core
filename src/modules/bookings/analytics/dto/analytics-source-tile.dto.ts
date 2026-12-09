import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsKpiDto } from '../../../dashboard/dto/analytics-kpi.dto.js';

export class AnalyticsSourceTileDto {
  @ApiProperty({ type: () => AnalyticsKpiDto })
  kpi: AnalyticsKpiDto;

  @ApiProperty({ type: Number, nullable: true, description: 'Share of the number it is counted against, percent; null when that number is 0' })
  pct: number | null;
}
