import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { ServiceSalesRow } from '../../../bookings/interfaces/service-sales-row.interface.js';
import { serviceCategoryRows, serviceReportRows } from './service-report.js';

const row = (
  serviceId: string,
  categoryId: string | null,
  count: number,
  revenue: number,
  discounted = 0,
): ServiceSalesRow => ({
  serviceId,
  title: `Услуга ${serviceId}`,
  categoryId,
  categoryName: categoryId && `Категория ${categoryId}`,
  count,
  revenue: new Prisma.Decimal(revenue),
  discounted,
});

describe('service report rules', () => {
  const current = [row('1', 'a', 2, 200, 1), row('2', 'a', 1, 100), row('3', null, 1, 100)];
  const previous = [row('1', 'a', 1, 100)];

  it('orders services by revenue and compares with the previous period', () => {
    const rows = serviceReportRows(current, previous);
    expect(rows.map((item) => item.serviceId)).toEqual(['1', '2', '3']);
    expect(rows[0]).toMatchObject({ avgPrice: 100, deltaPct: 100, discountedPct: 50 });
    expect(rows[1].deltaPct).toBeNull();
  });

  it('has no change without a previous period', () => {
    expect(serviceReportRows(current, undefined).every((item) => item.deltaPct === null)).toBe(true);
  });

  it('sums categories and keeps services without a category as one row', () => {
    const rows = serviceCategoryRows(current, previous);
    expect(rows.map((item) => [item.categoryId, item.revenue, item.sharePct])).toEqual([
      ['a', 300, 75],
      [null, 100, 25],
    ]);
    expect(rows[0].deltaPct).toBe(200);
  });
});
