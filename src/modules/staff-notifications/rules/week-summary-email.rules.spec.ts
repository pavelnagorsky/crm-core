import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { WeekSummaryLocation } from '../interfaces/week-summary-location.interface.js';
import { weekSummaryLocation } from '../testing/week-summary-location.js';
import {
  isEmptyWeek,
  loadPercent,
  revenueChange,
  weekSummaryData,
} from './week-summary-email.rules.js';

const D = MoneyUtils.decimal;
const plain = (text: string | null) => text?.replace(/\s/g, ' ');
const letter = (locations: WeekSummaryLocation[], severalLocations = false) =>
  weekSummaryData({
    recipientEmail: 'irina@example.test',
    brandId: 'brand',
    brandName: 'STUDIO 12',
    locations,
    severalLocations,
    periodLabel: '14-20 декабря',
    frontendDomain: 'https://klendo.by',
  });
const north = weekSummaryLocation({
  locationId: 'north',
  name: 'Север',
  revenue: D(3940),
  visits: 81,
  previous: { revenue: D(4000), visits: 82 },
  load: { capacityMinutes: 3000, bookedMinutes: 1740 },
  ahead: { bookings: 48, load: { capacityMinutes: 3000, bookedMinutes: 600 } },
});

describe('weekSummaryData', () => {
  it('one location: change, average check, load, staff and the link', () => {
    const data = letter([weekSummaryLocation()]);
    expect(plain(data.revenues[0].amount)).toBe('4 280,00 BYN');
    expect(plain(data.revenues[0].avgCheck)).toBe('49,77 BYN');
    expect(data).toMatchObject({
      revenues: [{ change: { direction: 'MORE', percent: 12 } }],
      locationId: 'center',
      locationName: null,
      visits: 86,
      visitsChange: '+9',
      visitsGrew: true,
      load: 64,
      staffTitle: 'Мастера',
      moreStaff: 0,
      locations: [],
      aheadBookings: 52,
      aheadLoad: 41,
      analyticsUrl: 'https://klendo.by/app/locations/center/analytics',
      settingsUrl:
        'https://klendo.by/app/locations/center/notifications?tab=mine',
    });
    expect(data.staff.map((row) => row.name)).toEqual(['Ольга', 'Анна']);
  });

  it('names the only location of the letter when the brand has more', () => {
    expect(letter([weekSummaryLocation()], true).locationName).toBe('Центр');
  });

  it('several locations: totals, a line for each, no staff and no button', () => {
    const data = letter([weekSummaryLocation(), north], true);
    expect(plain(data.revenues[0].amount)).toBe('8 220,00 BYN');
    // 8220 against 7821, 167 visits against 159.
    expect(data).toMatchObject({
      revenues: [{ change: { direction: 'MORE', percent: 5 } }],
      locationId: null,
      visits: 167,
      visitsChange: '+8',
      newClients: 28,
      load: null,
      staff: [],
      analyticsUrl: null,
      // By minutes (1010 of 4000), not the average of 41% and 20%.
      aheadLoad: 25,
    });
    expect(data.locations).toMatchObject([
      { name: 'Центр', visits: 86, load: 64 },
      {
        name: 'Север',
        visits: 81,
        load: 58,
        url: 'https://klendo.by/app/locations/north/analytics',
      },
    ]);
  });

  it('compares nothing when one of the locations has no week before', () => {
    const data = letter(
      [weekSummaryLocation(), { ...north, previous: null }],
      true,
    );
    expect(data.revenues[0].change).toBeNull();
    expect(data.visitsChange).toBeNull();
  });

  it('two currencies: a revenue and an average check for each', () => {
    const data = letter(
      [weekSummaryLocation(), { ...north, currency: 'PLN' }],
      true,
    );
    expect(data.revenues.map((row) => plain(row.amount))).toEqual([
      '4 280,00 BYN',
      '3 940,00 PLN',
    ]);
    expect(data.revenues.map((row) => row.change)).toEqual([
      { direction: 'MORE', percent: 12 },
      { direction: 'LESS', percent: 2 },
    ]);
  });

  it('names five people and counts the rest', () => {
    const staff = ['А', 'Б', 'В', 'Г', 'Д', 'Е', 'Ж'].map((name) => ({
      name,
      revenue: D(10),
    }));
    const data = letter([weekSummaryLocation({ staff })]);
    expect(data.staff).toHaveLength(5);
    expect(data.moreStaff).toBe(2);
  });

  it('sales without visits have no average check', () => {
    const data = letter([weekSummaryLocation({ visits: 0 })]);
    expect(data.revenues[0].avgCheck).toBeNull();
    expect(data).toMatchObject({ visitsChange: '-77', visitsGrew: false });
  });
});

it('revenueChange', () => {
  expect(revenueChange(D(90), D(100))).toEqual({
    direction: 'LESS',
    percent: 10,
  });
  expect(revenueChange(D(100), D(100))).toEqual({
    direction: 'SAME',
    percent: 0,
  });
  expect(revenueChange(D(100), D(0))).toBeNull();
});

it('loadPercent: null when nobody works', () => {
  expect(loadPercent([{ capacityMinutes: 0, bookedMinutes: 0 }])).toBeNull();
  expect(loadPercent([{ capacityMinutes: 60, bookedMinutes: 0 }])).toBe(0);
});

it('isEmptyWeek: a sale without visits is a week to tell about', () => {
  const empty = weekSummaryLocation({ visits: 0, revenue: D(0) });
  expect(isEmptyWeek([empty])).toBe(true);
  expect(isEmptyWeek([empty, north])).toBe(false);
  expect(isEmptyWeek([{ ...empty, revenue: D(5) }])).toBe(false);
});
