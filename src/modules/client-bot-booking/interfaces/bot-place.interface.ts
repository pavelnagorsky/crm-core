import { LocationTerms } from '../../location/terms/interfaces/location-terms.interface.js';

/** A location of the salon as the bot tells about it. */
export interface BotPlace {
  id: string;
  brandId: string;
  name: string;
  city: string | null;
  address: string | null;
  phone: string | null;
  timezone: string;
  currency: string;
  terms: LocationTerms;
  /** «Как добраться». */
  mapUrl: string | null;
  /** The booking page; null: none is published. */
  pageUrl: string | null;
  /** Its booking page names people. */
  showStaff: boolean;
  /** Its booking page names resources: tables, rooms. */
  showResources: boolean;
}
