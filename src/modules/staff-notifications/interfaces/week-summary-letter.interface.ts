import { WeekSummaryLocation } from './week-summary-location.interface.js';

/** What one letter is built from. */
export interface WeekSummaryLetter {
  recipientEmail: string;
  brandId: string;
  brandName: string;
  /** The locations the person sees and has on, in the order of the cabinet. */
  locations: WeekSummaryLocation[];
  /** The brand has other locations: a letter about one of them names it. */
  severalLocations: boolean;
  /** «14-20 декабря» */
  periodLabel: string;
  frontendDomain: string;
}
