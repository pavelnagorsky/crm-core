import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';

/** The client's earliest booking that is not deleted, by creation: the one that acquired the client. */
export interface FirstClientBooking {
  id: string;
  createdAt: Date;
  trafficSource: TrafficSource | null;
  trafficSourceDetail: string | null;
  /** «Кто порекомендовал» picked with the booking. */
  referredById: string | null;
}
