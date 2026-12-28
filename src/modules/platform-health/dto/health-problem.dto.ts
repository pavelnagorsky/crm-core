import { ApiProperty } from '@nestjs/swagger';
import { HealthProblemCode } from '../enums/health-problem-code.enum.js';
import type { HealthFacts } from '../interfaces/health-facts.type.js';
import { HealthProblem } from '../interfaces/health-problem.interface.js';

export class HealthProblemDto {
  @ApiProperty({ enum: HealthProblemCode, enumName: 'HealthProblemCode' })
  code: HealthProblemCode;

  @ApiProperty({ type: Date, nullable: true })
  since: Date | null;

  @ApiProperty({
    type: 'object',
    additionalProperties: {
      oneOf: [{ type: 'string' }, { type: 'number' }],
    },
  })
  params: HealthFacts;

  static fromProblem(problem: HealthProblem): HealthProblemDto {
    const dto = new HealthProblemDto();
    dto.code = problem.code;
    dto.since = problem.since;
    dto.params = problem.params;
    return dto;
  }
}
