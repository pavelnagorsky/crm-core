import { Location } from '@prisma/client';
import { ToolPeriod } from '../../../enums/tool-period.enum.js';
import { ResolvedPeriod } from '../../../interfaces/resolved-period.interface.js';
import { ToolRunContext } from '../../../interfaces/tool-run-context.interface.js';

/** One location of a get_report call: the period in its time zone, already cut to today. */
export interface ReportRequest {
  location: Location;
  /** The period word the model sent: names an unfinished week or month. */
  word: ToolPeriod;
  period: ResolvedPeriod;
  ctx: ToolRunContext;
}
