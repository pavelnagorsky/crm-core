import { Prisma } from '@prisma/client';
import { WeekSummaryLoad } from './week-summary-load.interface.js';
import { WeekSummaryStaff } from './week-summary-staff.interface.js';

/** The past week of one location, as «Аналитика» shows it, and what is booked for the current one. */
export interface WeekSummaryLocation {
  locationId: string;
  name: string;
  currency: string;
  /** «мастера», «тренеры»: the word of the location for its people. */
  staffTerm: string;
  revenue: Prisma.Decimal;
  visits: number;
  /** The week before; null when the location was not in Klendo for the whole of it. */
  previous: { revenue: Prisma.Decimal; visits: number } | null;
  load: WeekSummaryLoad;
  newClients: number;
  cancelled: number;
  noShow: number;
  /** People with revenue, the biggest first. */
  staff: WeekSummaryStaff[];
  ahead: { bookings: number; load: WeekSummaryLoad };
}
