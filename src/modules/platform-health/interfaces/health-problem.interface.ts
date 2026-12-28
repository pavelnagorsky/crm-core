import { HealthProblemCode } from '../enums/health-problem-code.enum.js';
import { HealthFacts } from './health-facts.type.js';

export interface HealthProblem {
  code: HealthProblemCode;
  since: Date | null;
  params: HealthFacts;
}
