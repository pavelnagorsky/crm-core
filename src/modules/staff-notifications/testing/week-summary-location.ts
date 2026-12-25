import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { WeekSummaryLocation } from '../interfaces/week-summary-location.interface.js';

/** The week of the approved mockup: «Центр», 14-20 December. */
export function weekSummaryLocation(
  over: Partial<WeekSummaryLocation> = {},
): WeekSummaryLocation {
  return {
    locationId: 'center',
    name: 'Центр',
    currency: 'BYN',
    staffTerm: 'мастера',
    revenue: MoneyUtils.decimal(4280),
    visits: 86,
    previous: { revenue: MoneyUtils.decimal(3821), visits: 77 },
    load: { capacityMinutes: 1000, bookedMinutes: 640 },
    newClients: 14,
    cancelled: 5,
    noShow: 2,
    staff: [
      { name: 'Ольга', revenue: MoneyUtils.decimal(1640) },
      { name: 'Анна', revenue: MoneyUtils.decimal(1310) },
    ],
    ahead: {
      bookings: 52,
      load: { capacityMinutes: 1000, bookedMinutes: 410 },
    },
    ...over,
  };
}
