import { ApiProperty } from '@nestjs/swagger';
import { HealthProblemCode } from '../enums/health-problem-code.enum.js';
import { HealthRowKey } from '../enums/health-row-key.enum.js';
import { HealthIncident } from '../interfaces/health-incident.interface.js';

export class HealthIncidentDto {
  @ApiProperty({
    enum: HealthRowKey,
    enumName: 'HealthRowKey',
    nullable: true,
    description: 'Null: the monitoring itself',
  })
  key: HealthRowKey | null;

  @ApiProperty({ enum: HealthProblemCode, enumName: 'HealthProblemCode' })
  code: HealthProblemCode;

  @ApiProperty({ type: Date })
  from: Date;

  @ApiProperty({ type: Date, nullable: true, description: 'Null: goes on' })
  to: Date | null;

  static fromIncident(incident: HealthIncident): HealthIncidentDto {
    const dto = new HealthIncidentDto();
    dto.key = incident.key;
    dto.code = incident.code;
    dto.from = incident.from;
    dto.to = incident.to;
    return dto;
  }
}
