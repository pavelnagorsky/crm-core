import { ServiceSalesRow } from '../../../bookings/interfaces/service-sales-row.interface.js';
import { deltaPct, sharePct } from '../../../dashboard/rules/analytics-kpi.js';

export interface ServiceReportRow {
  serviceId: string;
  title: string;
  categoryName: string | null;
  count: number;
  revenue: number;
  avgPrice: number;
  deltaPct: number | null;
  discountedPct: number;
}

export interface ServiceCategoryRow {
  categoryId: string | null;
  name: string | null;
  revenue: number;
  sharePct: number;
  deltaPct: number | null;
}

const sum = (values: Iterable<number>) => [...values].reduce((a, b) => a + b, 0);

/** Services by revenue; the change is against the same service in the previous period (null without one). */
export function serviceReportRows(
  current: readonly ServiceSalesRow[],
  previous: readonly ServiceSalesRow[] | undefined,
): ServiceReportRow[] {
  const before = previous && new Map(previous.map((row) => [row.serviceId, row]));
  return current
    .map((row) => {
      const revenue = row.revenue.toNumber();
      const was = before?.get(row.serviceId);
      return {
        serviceId: row.serviceId,
        title: row.title,
        categoryName: row.categoryName,
        count: row.count,
        revenue,
        avgPrice: row.count > 0 ? +(revenue / row.count).toFixed(2) : 0,
        deltaPct: before ? deltaPct(revenue, was?.revenue.toNumber() ?? 0) : null,
        discountedPct: sharePct(row.discounted, row.count),
      };
    })
    .sort((left, right) => right.revenue - left.revenue || left.title.localeCompare(right.title));
}

function byCategory(rows: readonly ServiceSalesRow[]): Map<string | null, ServiceCategoryRow> {
  const result = new Map<string | null, ServiceCategoryRow>();
  for (const row of rows) {
    const found = result.get(row.categoryId);
    const revenue = (found?.revenue ?? 0) + row.revenue.toNumber();
    result.set(row.categoryId, {
      categoryId: row.categoryId,
      name: row.categoryName,
      revenue,
      sharePct: 0,
      deltaPct: null,
    });
  }
  return result;
}

/** Categories by revenue with their share of all services; services without a category are one row. */
export function serviceCategoryRows(
  current: readonly ServiceSalesRow[],
  previous: readonly ServiceSalesRow[] | undefined,
): ServiceCategoryRow[] {
  const now = byCategory(current);
  const before = previous && byCategory(previous);
  const total = sum([...now.values()].map((row) => row.revenue));
  return [...now.values()]
    .map((row) => ({
      ...row,
      revenue: +row.revenue.toFixed(2),
      sharePct: sharePct(row.revenue, total),
      deltaPct: before ? deltaPct(row.revenue, before.get(row.categoryId)?.revenue ?? 0) : null,
    }))
    .sort((left, right) => right.revenue - left.revenue);
}
