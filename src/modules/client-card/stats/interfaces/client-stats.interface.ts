import { ClientMoneyStats } from './client-money-stats.interface.js';
import { ClientMonthStats } from './client-month-stats.interface.js';
import { ClientNextBookingStats } from './client-next-booking-stats.interface.js';
import { ClientReviewStats } from './client-review-stats.interface.js';
import { ClientTopStats } from './client-top-stats.interface.js';
import { ClientVisitStats } from './client-visit-stats.interface.js';

/** Statistics of the client card. `money`, `monthly` and `top` are null without client:read. */
export interface ClientStats {
  visits: ClientVisitStats;
  reviews: ClientReviewStats;
  locationsCount: number;
  nextBooking: ClientNextBookingStats | null;
  money: ClientMoneyStats[] | null;
  monthly: ClientMonthStats[] | null;
  top: ClientTopStats | null;
}
