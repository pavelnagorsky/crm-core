import { Prisma } from '@prisma/client';
import { ReportRange } from './report-range.interface.js';

export interface AccruedPay extends ReportRange {
  total: Prisma.Decimal;
  /** How many accruals. */
  count: number;
}
