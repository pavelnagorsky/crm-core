import { PageReadinessKey } from '../enums/page-readiness-key.enum.js';
import { PageReadinessStatus } from '../enums/page-readiness-status.enum.js';

export interface PageReadinessItem {
  key: PageReadinessKey;
  status: PageReadinessStatus;
  done: number;
  total: number;
}
