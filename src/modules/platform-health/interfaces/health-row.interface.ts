import { HealthRowKey } from '../enums/health-row-key.enum.js';
import { HealthCheck } from './health-check.interface.js';

export interface HealthRow extends HealthCheck {
  key: HealthRowKey;
}
