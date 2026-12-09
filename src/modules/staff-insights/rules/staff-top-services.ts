import { StaffServiceRevenue } from '../../bookings/interfaces/staff-service-revenue.interface.js';
import { sharePct } from '../../dashboard/rules/analytics-kpi.js';

export interface StaffTopService {
  serviceId: string;
  title: string;
  amount: number;
  sharePct: number;
}

/** The services a master earned the most with, each with its share of the master's service revenue. */
export function staffTopServices(
  rows: readonly StaffServiceRevenue[],
  staffId: string,
  limit: number,
): StaffTopService[] {
  const own = rows.filter((row) => row.staffId === staffId);
  const total = own.reduce((sum, row) => sum + row.revenue.toNumber(), 0);
  return own
    .filter((row) => row.revenue.gt(0))
    .sort(
      (left, right) =>
        right.revenue.comparedTo(left.revenue) ||
        left.serviceTitle.localeCompare(right.serviceTitle),
    )
    .slice(0, limit)
    .map((row) => ({
      serviceId: row.serviceId,
      title: row.serviceTitle,
      amount: row.revenue.toNumber(),
      sharePct: sharePct(row.revenue.toNumber(), total),
    }));
}
