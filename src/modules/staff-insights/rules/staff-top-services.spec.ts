import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { StaffServiceRevenue } from '../../bookings/interfaces/staff-service-revenue.interface.js';
import { staffTopServices } from './staff-top-services.js';

const row = (staffId: string, serviceId: string, revenue: number): StaffServiceRevenue => ({
  staffId,
  serviceId,
  serviceTitle: `Услуга ${serviceId}`,
  revenue: new Prisma.Decimal(revenue),
});

describe('staffTopServices', () => {
  const rows = [row('a', '1', 100), row('a', '2', 300), row('a', '3', 50), row('a', '4', 50), row('b', '5', 999)];

  it('takes the biggest services of the master with their shares', () => {
    const top = staffTopServices(rows, 'a', 3);
    expect(top.map((item) => item.serviceId)).toEqual(['2', '1', '3']);
    expect(top[0]).toMatchObject({ amount: 300, sharePct: 60 });
  });

  it('is empty for a master without services', () => {
    expect(staffTopServices(rows, 'c', 3)).toEqual([]);
  });
});
