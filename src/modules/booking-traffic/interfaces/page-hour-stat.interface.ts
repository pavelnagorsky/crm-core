import { TrafficSource } from '../enums/traffic-source.enum.js';

/** Counters of a booking page in one hour from one source. */
export interface PageHourStat {
  locationId: string;
  bookingPageId: string;
  hour: Date;
  source: TrafficSource;
  views: number;
  serviceSelects: number;
  slotSelects: number;
  formOpens: number;
}
