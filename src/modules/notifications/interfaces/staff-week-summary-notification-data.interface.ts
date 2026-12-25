import { WeekSummaryRevenue } from './week-summary-revenue.interface.js';
import { WeekSummaryRow } from './week-summary-row.interface.js';

export interface StaffWeekSummaryNotificationData {
  recipientEmail: string;
  brandId: string;
  brandName: string;
  /** The only location of the letter; null when there are several. */
  locationId: string | null;
  /** Named when the letter is about one location of several in the brand. */
  locationName: string | null;
  locationCount: number;
  /** «14-20 декабря» */
  periodLabel: string;
  /** One entry for each currency. */
  revenues: WeekSummaryRevenue[];
  visits: number;
  /** «+9», «-3»; null when there is nothing to compare with or nothing changed. */
  visitsChange: string | null;
  visitsGrew: boolean;
  /** Whole percent; null for several locations (each has its own) and when nobody worked. */
  load: number | null;
  newClients: number;
  cancelled: number;
  noShow: number;
  /** «Мастера» */
  staffTitle: string;
  /** Empty for several locations. */
  staff: { name: string; revenue: string }[];
  moreStaff: number;
  /** Empty for one location. */
  locations: WeekSummaryRow[];
  aheadBookings: number;
  aheadLoad: number | null;
  /** Null for several locations: their names are the links. */
  analyticsUrl: string | null;
  settingsUrl: string;
}
