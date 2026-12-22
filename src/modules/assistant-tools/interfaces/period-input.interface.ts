import { ToolPeriod } from '../enums/tool-period.enum.js';

/** A period as a tool input gives it: a word, and own dates for `custom`. */
export interface PeriodInput {
  period: ToolPeriod;
  from?: string;
  to?: string;
}
