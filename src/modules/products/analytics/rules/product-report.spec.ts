import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { productReportRows } from './product-report.js';

const dec = (value: number) => new Prisma.Decimal(value);

describe('productReportRows', () => {
  const sales = [
    { productId: 'a', title: 'Шампунь', quantity: dec(3), revenue: dec(90), cost: dec(60) },
    { productId: 'b', title: 'Масло', quantity: dec(1), revenue: dec(100), cost: null },
    { productId: 'c', title: 'Гель', quantity: dec(1), revenue: dec(10), cost: dec(5) },
  ];
  const stock = [
    { productId: 'a', quantity: dec(2), reorderLevel: dec(2) },
    { productId: 'b', quantity: dec(0), reorderLevel: dec(0) },
  ];

  it('orders by revenue and counts profit only with a cost price', () => {
    const rows = productReportRows(sales, stock);
    expect(rows.map((row) => row.productId)).toEqual(['b', 'a', 'c']);
    expect(rows.map((row) => row.profit)).toEqual([null, 30, 5]);
  });

  it('marks low stock only for a set reorder level that is reached', () => {
    const rows = productReportRows(sales, stock);
    expect(rows.map((row) => row.lowStock)).toEqual([false, true, false]);
    expect(rows[2].stock).toBeNull();
  });
});
