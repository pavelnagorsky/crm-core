import { PriceBook } from '../../pricing/engine/price-book.js';
import {
  PRICING_TODAY,
  pricingSnapshot,
  pricingStaff,
  surchargeRule,
  visitAt,
} from '../../pricing/engine/testing/pricing-snapshot.factory.js';
import {
  staffLinePrice,
  staffVisitPrice,
} from './booking-staff-price.rules.js';

/** «Пул» 25.00 an hour, +30% from 18:00; table 1 has its own 30.00 an hour. */
const book = new PriceBook(
  pricingSnapshot({
    services: { pool: 2500 },
    hourly: { pool: 120 },
    staff: [
      pricingStaff('table1', null, { pool: 3000 }),
      pricingStaff('table2'),
    ],
    rules: [
      surchargeRule('evening', {
        value: 3000,
        intervals: [{ start: 1080, end: 1440 }],
      }),
    ],
  }),
  PRICING_TODAY,
);
const selection = [{ serviceId: 'pool', stage: 0, clientShare: true, people: 1 }];
const WEDNESDAY = '2026-11-25';

describe('staff prices of an hourly line (docs/resources-rental-tech.md, 5.3)', () => {
  it('at a visit start: the price of the chosen length', () => {
    const window = { visit: visitAt(WEDNESDAY, '17:00'), dates: [] };
    expect(
      staffVisitPrice(book, null, selection, 'table2', window, null, [90]),
    ).toEqual({
      min: 4100,
      max: 4100,
    });
    // 17-18 30.00, 18-19 39.00.
    expect(
      staffLinePrice(book, null, selection, 0, 'table1', window, null, [120]),
    ).toEqual({
      min: 6900,
      max: 6900,
    });
  });

  it('over the window: the cheapest and the dearest start of that length', () => {
    const window = { visit: null, dates: [WEDNESDAY] };
    expect(
      staffVisitPrice(book, null, selection, 'table2', window, null, [120]),
    ).toEqual({
      min: 5000,
      max: 6500,
    });
  });

  it('without a chosen length over the window: the price of an hour', () => {
    const window = { visit: null, dates: [WEDNESDAY] };
    expect(staffVisitPrice(book, null, selection, 'table2', window)).toEqual({
      min: 2500,
      max: 3300,
    });
  });
});
