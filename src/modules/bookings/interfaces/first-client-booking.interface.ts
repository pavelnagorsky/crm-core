import { TrafficSource } from '../../../shared/traffic/enums/traffic-source.enum.js';

/** The client's earliest booking that is not deleted, by creation: the one that acquired the client. */
export interface FirstClientBooking {
  id: string;
  createdAt: Date;
  trafficSource: TrafficSource | null;
  trafficSourceDetail: string | null;
}
