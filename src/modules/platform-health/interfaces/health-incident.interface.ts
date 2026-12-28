import { HealthProblemCode } from '../enums/health-problem-code.enum.js';
import { HealthRowKey } from '../enums/health-row-key.enum.js';

export interface HealthIncident {
  /** Null: the monitoring itself. */
  key: HealthRowKey | null;
  code: HealthProblemCode;
  from: Date;
  /** Null while it goes on. */
  to: Date | null;
}
