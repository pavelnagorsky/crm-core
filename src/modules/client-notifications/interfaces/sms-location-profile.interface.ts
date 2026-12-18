import { LocationTerms } from '../../location/terms/interfaces/location-terms.interface.js';

/** Location values an SMS text is rendered with. */
export interface SmsLocationProfile {
  timezone: string;
  /** ISO code of the location currency: `BYN`. */
  currency: string;
  /** Brand name. */
  salon: string;
  /** "Город, адрес"; empty when unknown. */
  address: string;
  /** Empty when unknown. */
  locationPhone: string;
  /** Words for people and resources in booking texts. */
  terms: LocationTerms;
}
