import { ApiProperty } from '@nestjs/swagger';
import { ApiSignedAmount } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { StaffPerformanceMetrics } from '../interfaces/staff-performance-metrics.interface.js';

export class StaffPerformanceMetricsDto {
  @ApiSignedAmount({
    description:
      'Services of the member in completed visits plus the products the member sold.',
  })
  revenue: string;

  @ApiProperty({
    type: Number,
    description: 'Completed visits with a service of the member.',
  })
  visits: number;

  @ApiProperty({ type: Number, description: 'Clients of those visits.' })
  clients: number;

  @ApiProperty({
    type: Number,
    description:
      'Clients who had a completed visit with the member before the period.',
  })
  repeatClients: number;

  @ApiProperty({
    type: Number,
    description: 'Whole percent of repeat clients among the clients.',
  })
  repeatClientsPercent: number;

  static fromMetrics(metrics: StaffPerformanceMetrics): StaffPerformanceMetricsDto {
    const dto = new StaffPerformanceMetricsDto();
    dto.revenue = MoneyUtils.format(metrics.revenue);
    dto.visits = metrics.visits;
    dto.clients = metrics.clients;
    dto.repeatClients = metrics.repeatClients;
    dto.repeatClientsPercent = metrics.repeatClientsPercent;
    return dto;
  }
}
