import { HealthProblemCode } from '../enums/health-problem-code.enum.js';
import { HealthRowKey } from '../enums/health-row-key.enum.js';

export interface AlertRuleTarget {
  code: HealthProblemCode;
  rows: readonly HealthRowKey[];
  /** A rule about the monitoring itself: the rows cannot be trusted, nothing is broken for them. */
  control?: boolean;
}
