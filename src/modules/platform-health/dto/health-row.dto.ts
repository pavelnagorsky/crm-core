import { ApiProperty } from '@nestjs/swagger';
import { HealthRowKey } from '../enums/health-row-key.enum.js';
import { HealthStatus } from '../enums/health-status.enum.js';
import type { HealthFacts } from '../interfaces/health-facts.type.js';
import { HealthRow } from '../interfaces/health-row.interface.js';
import { HealthProblemDto } from './health-problem.dto.js';

export class HealthRowDto {
  @ApiProperty({ enum: HealthRowKey, enumName: 'HealthRowKey' })
  key: HealthRowKey;

  @ApiProperty({ enum: HealthStatus, enumName: 'HealthStatus' })
  status: HealthStatus;

  @ApiProperty({
    type: Date,
    nullable: true,
    description: 'When the positive check last confirmed the row',
  })
  confirmedAt: Date | null;

  @ApiProperty({
    type: 'object',
    description: 'A fact without data has no key',
    additionalProperties: {
      oneOf: [{ type: 'string' }, { type: 'number' }],
    },
  })
  facts: HealthFacts;

  @ApiProperty({ type: () => HealthProblemDto, isArray: true })
  problems: HealthProblemDto[];

  static fromRow(row: HealthRow): HealthRowDto {
    const dto = new HealthRowDto();
    dto.key = row.key;
    dto.status = row.status;
    dto.confirmedAt = row.confirmedAt;
    dto.facts = row.facts;
    dto.problems = row.problems.map((problem) =>
      HealthProblemDto.fromProblem(problem),
    );
    return dto;
  }
}
