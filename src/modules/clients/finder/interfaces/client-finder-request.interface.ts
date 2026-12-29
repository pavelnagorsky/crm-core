import { ClientPhoneReach } from './client-phone-reach.interface.js';

export interface ClientFinderRequest {
  brandId: string;
  /** What the person typed: the start of a name, or a phone. */
  query: string;
  reach: ClientPhoneReach;
  /** Clients who come to these locations today go first. */
  locationIds: string[];
  timezone: string;
  now: Date;
  page: number;
  pageSize: number;
}
