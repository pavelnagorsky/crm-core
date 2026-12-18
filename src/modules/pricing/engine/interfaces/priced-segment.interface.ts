/** A segment of an hourly line as «Проверка цены» shows it. Money in minor units. */
export interface PricedSegment {
  /** Local date, YYYY-MM-DD. */
  date: string;
  /** Local start minute; null when the line has no time. */
  startMinute: number | null;
  minutes: number;
  /** Price of an hour with the staff member. */
  hourPrice: number;
  /** Price of an hour with the surcharges of the segment, half up. */
  rate: number;
  /** Surcharges of the segment, display order. */
  ruleIds: string[];
}
