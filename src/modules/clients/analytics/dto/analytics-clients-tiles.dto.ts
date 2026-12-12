import { ApiProperty } from '@nestjs/swagger';
import { AnalyticsKpiDto } from '../../../dashboard/dto/analytics-kpi.dto.js';

export class AnalyticsClientsTilesDto {
  @ApiProperty({ type: AnalyticsKpiDto, description: 'Clients with a completed visit at the location in the period' })
  clients: AnalyticsKpiDto;

  @ApiProperty({ type: AnalyticsKpiDto, description: 'Clients whose first visit in the brand was at the location in the period' })
  newClients: AnalyticsKpiDto;

  @ApiProperty({ type: AnalyticsKpiDto, description: 'Clients with a completed visit in the period who were not new in it. New plus returning is all clients' })
  returningClients: AnalyticsKpiDto;

  @ApiProperty({
    type: AnalyticsKpiDto,
    nullable: true,
    description:
      'Share of the new clients of the previous period who came again within 60 days, among those whose 60 days have passed. No previous value, no series. Null while no such client exists yet (a new salon)',
  })
  returnedPct: AnalyticsKpiDto | null;

  @ApiProperty({ type: AnalyticsKpiDto, description: 'Average days between a visit in the period and the client\'s previous one' })
  avgIntervalDays: AnalyticsKpiDto;
}
