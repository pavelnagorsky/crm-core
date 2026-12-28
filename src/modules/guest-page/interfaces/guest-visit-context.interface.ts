import { Location } from '@prisma/client';
import { PerformersShown } from '../../booking-channels/interfaces/performers-shown.interface.js';

/** What a visit of «Мои записи» is shown by besides itself. */
export interface GuestVisitContext {
  location: Pick<
    Location,
    'clientChangesEnabled' | 'clientChangeNoticeMinutes' | 'reviewsEnabled'
  >;
  /** Whom the booking page of the location names. */
  shown: PerformersShown;
  /** Where the location is booked now; null when it is not, for this client either. */
  bookingPath: string | null;
  bookableServiceIds: ReadonlySet<string>;
  isReviewed: boolean;
  now: Date;
  /** The key of the booking link. */
  tokenOf: (bookingId: string) => string;
}
