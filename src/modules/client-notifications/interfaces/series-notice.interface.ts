import { SmsSeriesKind } from './sms-series-kind.interface.js';

/** What a client is told about a series, the series as it is now. */
export interface SeriesNotice {
  kind: SmsSeriesKind;
  seriesId: string;
  locationId: string;
  serviceTitle: string;
  staffName: string;
  /** 1..7, Monday first. */
  weekdays: number[];
  /** `19:00`, the local time of the location. */
  time: string;
  /** From this session on. */
  fromStartAt: Date;
  /** The last day, YYYY-MM-DD; null - no end. */
  endsOn: string | null;
  reason: string | null;
}
