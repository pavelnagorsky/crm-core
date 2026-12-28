import { HealthRow } from './health-row.interface.js';

export interface HealthReport {
  rows: HealthRow[];
  checkedAt: Date;
}
