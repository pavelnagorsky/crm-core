import { HealthStatus } from '../enums/health-status.enum.js';
import { HealthFacts } from './health-facts.type.js';
import { HealthProblem } from './health-problem.interface.js';

/** What one side (alerts or the positive check) says about a row. */
export interface HealthCheck {
  status: HealthStatus;
  confirmedAt: Date | null;
  facts: HealthFacts;
  problems: HealthProblem[];
}
