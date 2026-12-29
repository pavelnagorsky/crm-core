import { Prisma } from '@prisma/client';
import {
  noLoad,
  sessionAmount,
} from '../../occupancy/calculators/load-accumulators.js';
import { LocationTotals } from '../interfaces/location-totals.interface.js';
import { sumTotals } from '../rules/sum-totals.js';
import { ReportTotalsDto } from './report-totals.dto.js';

const worked = (bookedMinutes: number, capacityMinutes: number) => ({
  ...noLoad(),
  bookedMinutes,
  capacityMinutes,
});

const totals = (overrides: Partial<LocationTotals> = {}): LocationTotals => ({
  currency: 'BYN',
  revenue: new Prisma.Decimal(1240),
  visits: 8,
  newClients: 2,
  cancelled: 1,
  noShow: 0,
  load: worked(300, 480),
  before: { revenue: new Prisma.Decimal(1000), visits: 7 },
  ...overrides,
});

describe('totals', () => {
  it('are written as people read them', () => {
    const dto = ReportTotalsDto.of(totals());
    expect(dto.revenue).toMatch(/^1\s240,00\sBYN$/);
    expect(dto).toMatchObject({
      load: 63,
      before: { visits: 7, percent: 24 },
    });
    expect(dto.before?.revenue).toMatch(/^1\s000,00\sBYN$/);
  });

  it('nothing is divided by zero', () => {
    const nothing = { revenue: new Prisma.Decimal(0), visits: 0 };
    const dto = ReportTotalsDto.of(totals({ load: noLoad(), before: nothing }));
    expect(dto).toMatchObject({ load: null, before: { percent: null } });
  });

  it('of several locations are added up, the load by the minutes', () => {
    const sum = sumTotals([totals(), totals({ load: worked(60, 120) })])!;
    expect(ReportTotalsDto.of(sum)).toMatchObject({
      visits: 16,
      load: 60,
      before: { visits: 14, percent: 24 },
    });
  });

  it('where only groups work the load is in seats, as in the cabinet', () => {
    const sum = sumTotals([
      totals({ load: sessionAmount(60, 10, 10) }),
      totals({ load: sessionAmount(120, 10, 0) }),
    ])!;
    expect(ReportTotalsDto.of(sum).load).toBe(50);
  });

  it('a new location has no past, so the sum is not compared', () => {
    expect(sumTotals([totals(), totals({ before: null })])?.before).toBeNull();
  });

  it('different currencies are not added up', () => {
    expect(sumTotals([totals(), totals({ currency: 'EUR' })])).toBeNull();
  });
});
