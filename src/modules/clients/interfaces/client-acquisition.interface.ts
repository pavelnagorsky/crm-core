import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';

/** A client's first booking in the brand and the source it came from. */
export interface ClientAcquisition {
  bookingId: string;
  source: TrafficSource | null;
  detail: string | null;
  acquiredAt: Date;
  /** «Кто порекомендовал» picked with the booking (docs/loyalty-stage2-api.md, section 7). */
  referredById: string | null;
}
