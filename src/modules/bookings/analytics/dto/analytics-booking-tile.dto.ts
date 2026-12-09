import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsKpiDto } from '../../../dashboard/dto/analytics-kpi.dto.js';

export class AnalyticsBookingTileDto {
  @ApiProperty({ type: AnalyticsKpiDto })
  kpi: AnalyticsKpiDto;

  @ApiProperty({ type: Number, description: 'Share of all bookings of the period, percent' })
  sharePct: number;
}
