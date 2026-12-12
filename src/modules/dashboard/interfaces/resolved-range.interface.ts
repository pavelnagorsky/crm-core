import { SeriesGranularity } from '../enums/series-granularity.enum.js';

export interface ResolvedRange {
  from: Date;
  to: Date;
  previousFrom: Date;
  previousTo: Date;
  granularity: SeriesGranularity;
  timezone: string;
  currency: string;
  /** False when the request turned it off or the previous period starts before `dataSince`. */
  compareWithPrevious: boolean;
  /** Start of the first local day with data in Klendo; null while there is none. */
  dataSince: Date | null;
  /** The previous period starts on or after `dataSince`. */
  previousHasData: boolean;
}
