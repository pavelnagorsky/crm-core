import { ClientCohortReport } from '../../../bookings/interfaces/client-cohort-report.interface.js';
import { ClientMonthCohortRow } from '../../../bookings/interfaces/client-month-cohort-row.interface.js';
import { ClientReturnedTotals } from '../../../bookings/interfaces/client-returned-totals.interface.js';
import { ClientVisitIntervalReport } from '../../../bookings/interfaces/client-visit-interval-report.interface.js';
import { ResolvedRange } from '../../../dashboard/interfaces/resolved-range.interface.js';
import { TopClient } from '../rules/top-clients.js';

/** The clients of one period: who came, how they split into new and returning, and how often. */
export interface ClientsPeriodData {
  cohort: ClientCohortReport;
  intervals: ClientVisitIntervalReport;
}

export interface ClientsReportData {
  range: ResolvedRange;
  now: Date;
  current: ClientsPeriodData;
  /** Absent when the request turned the comparison off. */
  previous?: ClientsPeriodData;
  /** New clients of the previous period who came again within 60 days. */
  returned: ClientReturnedTotals;
  cohorts: ClientMonthCohortRow[];
  cohortMonths: Date[];
  topClients: (TopClient & { favouriteStaffName: string | null })[];
}
