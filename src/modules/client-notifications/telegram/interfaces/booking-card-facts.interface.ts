import { TextLine } from '../../../bookings/interfaces/text-line.interface.js';
import { LocationTerms } from '../../../location/terms/interfaces/location-terms.interface.js';

/** What a card of a visit in the bot is made of: a booking or a draft of one. */
export interface BookingCardFacts {
  startAt: Date;
  /** The end for the client, without the preparation after the last service. */
  endAt: Date;
  timezone: string;
  terms: LocationTerms;
  items: readonly (TextLine & { staffName: string })[];
  /** At least one service is paid by the abonement of the client. */
  byAbonement?: boolean;
  /** Ready text: «45 BYN». */
  price?: string | null;
  address?: string | null;
  phone?: string | null;
}
