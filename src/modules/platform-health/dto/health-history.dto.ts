import { ApiProperty } from '@nestjs/swagger';
import { HealthHistory } from '../interfaces/health-history.interface.js';
import { HealthIncidentDto } from './health-incident.dto.js';

export class HealthHistoryDto {
  @ApiProperty({ description: 'False: Grafana did not answer' })
  available: boolean;

  @ApiProperty({ type: () => HealthIncidentDto, isArray: true })
  incidents: HealthIncidentDto[];

  static fromHistory(history: HealthHistory): HealthHistoryDto {
    const dto = new HealthHistoryDto();
    dto.available = history.available;
    dto.incidents = history.incidents.map((incident) =>
      HealthIncidentDto.fromIncident(incident),
    );
    return dto;
  }
}
