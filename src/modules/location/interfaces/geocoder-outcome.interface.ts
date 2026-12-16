import type { GeocoderStatus } from '../enums/geocoder-status.enum.js';

export interface GeocoderOutcome {
  status: GeocoderStatus;
  /** Set when `status` is FOUND. */
  latitude?: number;
  longitude?: number;
}
