import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsKpiDto } from '../../../dashboard/dto/analytics-kpi.dto.js';

export class AnalyticsServicesTilesDto {
  @ApiProperty({ type: () => AnalyticsKpiDto })
  servicesRevenue: AnalyticsKpiDto;

  @ApiProperty({ type: () => AnalyticsKpiDto })
  servicesCount: AnalyticsKpiDto;

  @ApiProperty({ type: () => AnalyticsKpiDto })
  avgPrice: AnalyticsKpiDto;

  @ApiProperty({ type: () => AnalyticsKpiDto, description: 'Products sold, net of returns' })
  productsQty: AnalyticsKpiDto;

  @ApiProperty({ type: () => AnalyticsKpiDto })
  productsRevenue: AnalyticsKpiDto;

  @ApiProperty({ type: () => AnalyticsKpiDto, description: 'Products in the revenue of services and products, percent' })
  productsSharePct: AnalyticsKpiDto;
}
